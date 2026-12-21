# Master System Specification: Glyph Segmentation, Reconciliation, & Phenomenon Activation Engine

This document serves as the single source of truth for the core game architecture, covering the end-to-end pipeline from raw player ink strokes to instantiated in-game **Phenomena**. All mechanics here are intentionally decoupled from rendering perspectives and camera modes.

```
[Raw Canvas Ink]
       │
       ▼
[1. Spatial Segmentation & Clipping Validation]  ──> 9-Slot Cropped Canvases + Error Flags
       │
       ▼
[2. Normalization & ML Classification]           ──> 28x28 -> 512-D Embedding -> Raw ML Label
       │
       ▼
[3. Reconciliation / Ingestion Boundary]         ──> Immutable system_key & Live SQL Sigil Data
       │
       ▼
[4. Directional & Recipe Evaluation]             ──> Custom Recipe OR Procedural Assembly
       │
       ▼
[5. PhenomenonAssembler -> IPhenomenonBlueprint] ──> BasePhenomenon[] Instances + Caster Recoil
```

---

## Part 1: Glyph Segmentation & Recognition Pipeline

### 1.1 The 9-Slot Glyph Layout
Every cast glyph is decomposed spatially into a $3 \times 3$ logical grid:

| Grid Position | Slot Key(s) | Assigned Sigil Role |
| :--- | :--- | :--- |
| **Center** | `C` | **Effector Sigil** (Element, payload, visuals) |
| **Cardinals** | `N`, `S`, `E`, `W` | **Position Sigils** (Direction anchors, movement state) |
| **Diagonals** | `NW`, `NE`, `SW`, `SE` | **Form Sigils** (Geometry, collision properties, scalars) |

---

### 1.2 Multi-Stage Segmentation Algorithm

To reliably separate hand-drawn strokes without requiring strict drawing boxes, segmentation runs in five deterministic passes:

#### Step 1: Global Flood Fill & Dust Filtering
1. Scan the canvas using a stack-based flood fill (`alphaThreshold` $= 20$) with a small DPR-scaled gap tolerance ($1.5\text{–}2 \times \text{DPR}$) to bridge minor stroke breaks.
2. Compute the mean pixel area of all detected blobs. Filter out stray dots/dust using:
   $$\text{noiseThreshold} = \max\left(\text{absoluteFloorPixels},\; \text{meanPixelCount} \times 0.35\right)$$

#### Step 2: Cardinal Anchor Detection (`N`, `S`, `E`, `W`)
1. Calculate the centroid $(c_x, c_y)$ of each valid blob relative to the canvas center $(C_x, C_y)$.
2. Score each blob against each cardinal axis using a cross-axis penalty so diagonal strokes cannot hijack cardinal slots:
   $$\text{Score}_{E} = (c_x - C_x) - |c_y - C_y| \cdot k_{\text{penalty}}$$
   *(Mirrored for `W`, `N`, and `S`, where $k_{\text{penalty}} \in [1.5, 2.5]$).*
3. The highest-scoring blob exceeding the minimum distance threshold claims that cardinal slot, and its global label is added to `usedLabels`.

#### Step 3: Center Effector Isolation (`C`) with Protection Clamp
1. Find the **innermost point** (closest bounding-box corner/edge midpoint to canvas center) of each detected cardinal anchor to form an initial central bounding box.
2. **Minimum Span Fallback:** If the box collapses below $12\%$ of canvas size (e.g., when only 1 cardinal anchor is drawn), anchor a minimum box centered at $(C_x, C_y)$.
3. **Maximum Center Clamp (Corner Protection):** Prevent far-out or short cardinal anchors from stretching the Effector box into the diagonal corners by clamping the box to a maximum radius of $35\%$ from the center:
   $$r_{\max} = 0.35 \cdot \min(w, h)$$
   This caps the Effector search area to the central $70\% \times 70\%$ region, mathematically protecting a $15\%$ outer margin on all sides for diagonal sigils.
4. **Inward Padding:** Shrink the box inward by $15\%$ on each axis to avoid grazing cardinal arrow tips.
5. Run regional flood fill (`resolveRegionSigil`) inside these bounds, claim all matching global labels into `usedLabels`, and crop the Effector.

#### Step 4: Diagonal Form Isolation (`NW`, `NE`, `SW`, `SE`)
1. Build each corner's inner bounds from its two adjacent cardinal anchors and the resolved Effector box.
2. **Outer Edge Extension:** Force the outer boundaries of every diagonal zone all the way to the absolute edges of the canvas (`0`, `w`, `h`):
   * `NW`: $\text{minX} = 0,\; \text{minY} = 0$
   * `NE`: $\text{maxX} = w,\; \text{minY} = 0$
   * `SE`: $\text{maxX} = w,\; \text{maxY} = h$
   * `SW`: $\text{minX} = 0,\; \text{maxY} = h$
   *This ensures short cardinal anchors never clip Form sigils drawn deep into the corners.*
3. Run `resolveRegionSigil`, reject any blob whose underlying global label is already in `usedLabels`, and select the largest remaining candidate.

#### Step 5: Edge-Bleed Rejection & Smart Clipping Error Detection
Inside `resolveRegionSigil`:
* **Bleed-In Filtering:** When multiple significant blobs appear inside a search box, any blob touching the artificial search wall (`touchesBoundsEdge === true`) is dropped as accidental bleed-in if its size is less than $60\%$ of the local regional mean.
* **Smart Clipping Errors:** If a **kept** primary blob (especially the Center Effector) touches the artificial walls (`x0`, `x1`, `y0`, `y1`) of its search box, it proves the user drew their anchors too tightly around the sigil. The engine flags that slot with an actionable error state so the UI can warn the player (e.g., *"Center sigil is constrained by directional arrows; draw anchors further outward"*).

---

### 1.3 Normalization & ML Classification Pipeline
Before running inference on any segmented slot, strokes are normalized to eliminate canvas aspect distortion and styling artifacts:
1. Extract only pixels belonging to the accepted label(s) for that slot.
2. Place them centered onto a **square** canvas sized to $\max(\text{width}, \text{height}) + 2 \cdot \text{padding}$ with a pure white background (`#ffffff`) and pure black ink (`#000000`).
3. Downsample to a $28 \times 28$ grayscale tensor, inverted so ink $= 1.0$ and background $= 0.0$ (shape `[1, 28, 28, 1]`).
4. Pass through the QuickDraw CNN feature extractor (`dense` layer with `tanh` activation) to obtain a $512$-dimensional embedding vector.
5. Pass the $512$-D embedding through the trained classifier (MLP/SVM) to output the predicted class label and confidence score.

---

### 1.4 Reconciliation: The Ingestion Boundary
ML classifier labels are **volatile** (models get retrained, labels get renamed). Game engine rules must **never** branch on raw ML label strings.

We enforce a strict **Ingestion Boundary** right after classification:

```
[Classifier Output]       [Database Lookup Table]         [Game Engine Domain]
   "eff-fire"       ───>  ml_label -> system_key   ───>   EffectorSigil {
                          (synced with model)               systemKey: 'SIGIL_EFF_FIRE_PYRE',
                                                            elementId: 'FIRE', ...
                                                          }
```

* **`ml_label`**: Kept in sync with the trained model's class list. Used *only* at the ingestion boundary to look up the database entry.
* **`system_key` / `id`**: Immutable programmatic identifier used by recipes and logs.
* **Data-Driven Properties**: The engine evaluates semantic properties (`elementId`, `behaviorType`, `shapeType`, `statusPayloads`) rather than hardcoding checks for specific sigil names.

---

## Part 2: Sigil Taxonomy & Strict Slot Responsibilities

Each of the three sigil categories owns a **non-overlapping** slice of phenomenon construction:

```
┌──────────────────────┐    ┌──────────────────────┐    ┌──────────────────────┐
│    EFFECTOR SLOT     │    │      FORM SLOT       │    │    POSITION SLOT     │
│     (Center: C)      │    │ (Diagonals: NW..SE)  │    │ (Cardinals: N,S,E,W) │
├──────────────────────┤    ├──────────────────────┤    ├──────────────────────┤
│ Substance & Payload  │    │ Geometry & Physics   │    │ Traversal & Origin   │
│ • Element ID         │    │ • Shape Type         │    │ • Movement State     │
│ • Base Hit Damage    │    │ • Radius / Bounds    │    │   (Stationary,       │
│ • Status Payloads    │    │ • Penetration Count  │    │    Projectile, etc.) │
│ • Visual Theme / VFX │    │ • Damage/Tick Scalars│    │ • Direction Vectors  │
│ • Damage Category    │    │ • Recoil Impulse     │    │ • Placement Offset   │
└──────────────────────┘    └──────────────────────┘    └──────────────────────┘
```

### Critical Design Boundaries
* **Movement is owned by Position, NOT Form:** Whether a phenomenon stays stationary in place or travels as a projectile is decided strictly by the Position sigil(s). Form only defines the *shape* and *collision behavior* of that phenomenon.
* **Penetration is a Form Property, NOT a Status Effect:** Status effects live on victims and tick over time. Penetration (e.g., from a *Condense* form sigil) is a physical property tracked on the phenomenon entity itself via a decrementing counter (`penetrationRemaining`).
  * `penetrationCount = 1`: Consumed on first entity hit (e.g., bursting *Sphere*).
  * `penetrationCount = N`: Passes through $N$ entities before dissipating (e.g., *Condense*).
  * `penetrationCount = Infinity`: Persistent area that does not expire on contact (e.g., *Whirl* vortex).
* **Forms Scale, They Do Not Define Base Damage:** Forms apply multipliers (`hitDamageMultiplier`, `tickDamageMultiplier`, `durationMultiplier`, `intervalMultiplier`) to the Effector's numbers. For example, *Sphere* boosts direct hit damage ($1.2\times$) with no penetration, while *Whirl* lowers direct hit damage ($0.3\times$) while multiplying status duration ($2.0\times$) and pulsing continuously.

---

## Part 3: Elements, Composable Effects, & Visual Themes

### 3.1 Elements as Composable Effect Registries
An Element is **not** a monolithic hard-coded behavior—it is a registry of reusable status effects and baseline visual data:
* **Cross-Element Sharing:** Distinct elements can reference the same underlying engine effects:
  * `BURNING`: Used by `FIRE` and `LIGHTNING`.
  * `SLOWED`: Used by `WATER`, `EARTH`, and ash-based `FIRE` sigils.
  * `STUNNED`: Used by `LIGHTNING` and blunt `EARTH`.
* **Same-Element Sigil Diversity:** Two sigils sharing `elementId: 'FIRE'` can play completely different roles (e.g., *Pyre* with high direct hit damage and short burn vs. *Cinder* with low hit damage, heavy lingering burn, and an excluded or overridden debuff).

### 3.2 Visual Variants Without Element Bloat (The "Blue Fire" Rule)
Never create a new element enum (e.g., `Element.BLUE_FIRE`) for color or flavor variants—doing so duplicates elemental reactions, interactions, and recipes.

Instead, decouple **Mechanics** from **Presentation**:
* **Mechanical Layer:** Remains `elementId: 'FIRE'` so all fire recipes, ignition rules, and counters work universally. If a variant has a mechanical twist (e.g., Soul Fire ignoring thermal armor), express it via an optional `damageCategory` tag (`'THERMAL' | 'SPIRITUAL' | 'KINETIC'`).
* **Presentation Layer (`ElementVisualData` / `VisualTheme`):** Stores `primaryColor`, `secondaryColor`, `particleVfxKey`, and `audioBankId`. Elements provide default visual data, which individual sigils can optionally override.

### 3.3 Relational SQL Inheritance (Preventing Snapshot Rot)
Sigils must **never** store copied JSON snapshots of their element's effects. If an element is updated (e.g., adding a new effect to `FIRE` or removing an old one), every linked sigil must inherit that change automatically.

#### Database Schema Blueprint
```sql
-- 1. Elements own default presentation data
CREATE TABLE elements (
    id VARCHAR(32) PRIMARY KEY,            -- e.g. 'FIRE', 'WATER', 'LIGHTNING'
    display_name VARCHAR(64) NOT NULL,
    primary_color VARCHAR(9) NOT NULL,
    secondary_color VARCHAR(9) NOT NULL,
    particle_vfx_key VARCHAR(64) NOT NULL
);

-- 2. Baseline status effects owned by each element (using discrete ticks)
CREATE TABLE element_effects (
    id SERIAL PRIMARY KEY,
    element_id VARCHAR(32) REFERENCES elements(id) ON DELETE CASCADE,
    effect_type VARCHAR(32) NOT NULL,      -- 'BURNING', 'SLOWED', 'STUNNED', 'MELT'
    base_tick_damage INT NOT NULL DEFAULT 10,
    interval_ticks INT NOT NULL DEFAULT 5, -- e.g. 5 ticks = 0.5s at 10 Hz
    duration_ticks INT NOT NULL DEFAULT 40,-- e.g. 40 ticks = 4.0s at 10 Hz
    base_magnitude NUMERIC(4,2) DEFAULT NULL
);

-- 3. Sigil definitions (decoupled ml_label vs immutable id/system_key)
CREATE TABLE sigils (
    id VARCHAR(64) PRIMARY KEY,            -- Immutable system key
    ml_label VARCHAR(64) UNIQUE NOT NULL,  -- Synced with SVM/MLP classifier
    display_label VARCHAR(64) NOT NULL,
    sigil_type VARCHAR(16) NOT NULL,       -- 'effector', 'form', 'position'
    element_id VARCHAR(32) REFERENCES elements(id),
    tier INT NOT NULL DEFAULT 1,
    base_hit_damage INT NOT NULL DEFAULT 100,
    damage_category VARCHAR(24) DEFAULT 'THERMAL',
    visual_theme_override JSONB DEFAULT NULL,
    description TEXT
);

-- 4. Delta overrides only (keeps sigils dynamically synced with their element)
CREATE TABLE sigil_effect_overrides (
    sigil_id VARCHAR(64) REFERENCES sigils(id) ON DELETE CASCADE,
    effect_type VARCHAR(32) NOT NULL,
    tick_damage_mult NUMERIC(4,2) DEFAULT 1.0,
    duration_ticks_override INT DEFAULT NULL,
    interval_ticks_override INT DEFAULT NULL,
    is_excluded BOOLEAN DEFAULT FALSE,     -- Opts a sigil out of an inherited effect
    PRIMARY KEY (sigil_id, effect_type)
);
```

#### Live Dynamic Resolution Query
```sql
SELECT 
    s.id AS sigil_id,
    s.element_id,
    ee.effect_type,
    COALESCE(ROUND(ee.base_tick_damage * seo.tick_damage_mult), ee.base_tick_damage) AS final_tick_damage,
    COALESCE(seo.interval_ticks_override, ee.interval_ticks) AS final_interval_ticks,
    COALESCE(seo.duration_ticks_override, ee.duration_ticks) AS final_duration_ticks,
    ee.base_magnitude
FROM sigils s
JOIN element_effects ee ON s.element_id = ee.element_id
LEFT JOIN sigil_effect_overrides seo
       ON s.id = seo.sigil_id AND ee.effect_type = seo.effect_type
WHERE s.id = $1
  AND COALESCE(seo.is_excluded, FALSE) = FALSE;
```

---

## Part 4: Discrete Tick Standard & Combat Math

### 4.1 Engine-Wide Discrete Tick Standard
All durations, periodic pulses, status DoT intervals, and phenomenon lifetimes run on a unified fixed tick rate to eliminate floating-point drift:

$$\text{TICK\_HZ} = 10\text{ Hz} \implies \Delta t = 0.10\text{ s} = 100\text{ ms per tick}$$

$$\text{totalTicks} = \max\left(1,\; \text{round}\left(\frac{\text{durationSeconds}}{\Delta t}\right)\right)$$

```typescript
export const GAME_TICK_CONFIG = {
  TICK_HZ: 10,
  TICK_DELTA_SEC: 0.10,
} as const;
```

### 4.2 Independent Component Combat Model
* **No Player Stat Scaling:** Damage is determined purely by the sigil's intrinsic values, tier, and active Form/Split scalars.
* **No Fixed Damage Budget:** Phenomena do **not** split a fixed pie chart of damage across effects. Direct hit damage and status effect payloads are independent components—rewarding smart positioning, multi-target piercing, and lingering zones with higher cumulative output.

For any assembled phenomenon:
1. **Direct Hit Damage:**
   $$D_{\text{hit}} = \text{round}\left(D_{\text{sigilBase}} \cdot M_{\text{formHit}} \cdot M_{\text{split}}\right)$$
2. **Each Inherited Status Payload** (resolved independently):
   $$D_{\text{tick}} = \text{round}\left(D_{\text{baseTick}} \cdot M_{\text{formTick}} \cdot M_{\text{split}}\right)$$
   $$T_{\text{duration}} = \max\left(1,\; \text{round}\left(T_{\text{baseDuration}} \cdot M_{\text{formDuration}}\right)\right)$$
   $$T_{\text{interval}} = \max\left(1,\; \text{round}\left(T_{\text{baseInterval}} \cdot M_{\text{formInterval}}\right)\right)$$

---

## Part 5: Directional Resolution & Recoil System

### 5.1 Decoupling Slot Direction from Position Behavior
* The **Slot(s) occupied** (`N`, `S`, `E`, `W`) determine the **abstract spatial vector(s)** via an injectable `IDirectionalBasis` (keeping the engine completely agnostic of world/camera orientation).
* The **Position Sigil** drawn inside the slot determines **how that vector is used**:
  * `STATIONARY`: Spawns at an offset from the caster, $\vec{P}_{\text{spawn}} = \vec{P}_{\text{caster}} + (\vec{d} \cdot R_{\text{placement}})$.
  * `LINEAR_PROJECTILE`: Travels along velocity vector $\vec{V} = \vec{d} \cdot \text{speed}$.
  * `SELF_DASH` *(future)*: Applies $\vec{d}$ directly to the caster's velocity.

### 5.2 Cardinal Combination Matrix (1 to 4 Active Slots)

| Active Slots | Pattern | Behavior & Emission Output | Net Recoil Direction |
| :--- | :--- | :--- | :--- |
| **1 Slot** (e.g., `E`) | `FOCUSED` | 1 emission along $\vec{E}$. | $-\vec{E}$ |
| **2 Adjacent** (e.g., `N + E`) | `ANGLED_BLEND` | If same Position sigil: 1 blended emission along $\frac{\vec{N}+\vec{E}}{\|\vec{N}+\vec{E}\|}$.<br>If different Position sigils: 2 independent emissions. | $-\frac{\vec{N}+\vec{E}}{\|\vec{N}+\vec{E}\|}$ |
| **2 Opposite** (e.g., `E + W`) | `TWIN_SPLIT` | 2 separate emissions along $\vec{E}$ and $\vec{W}$. | $\vec{0}$ (Cancels out) |
| **3 Slots** (e.g., `N + E + W`) | `TRI_SPREAD` | 3 separate emissions along $\vec{N}$, $\vec{E}$, $\vec{W}$. | Opposite the unpaired slot ($-\vec{N}$) |
| **All 4 Slots** (`N+S+E+W`) | `OMNI` | **Stationary:** 1 emission centered on caster ($\vec{0}$ offset).<br>**Projectile:** 4-way radial burst. | $\vec{0}$ (Cancels out) |

### 5.3 Recoil & Multi-Emission Scaling
1. **Net Caster Recoil:** Computed automatically from the vector sum of all emitted directions $\{\vec{d}_1, \dots, \vec{d}_k\}$ and the Form sigil's `recoilImpulse`:
   $$\vec{F}_{\text{net}} = \sum_{i=1}^{k} \vec{d}_i$$
   $$\vec{J}_{\text{recoil}} = -\vec{F}_{\text{net}} \cdot \text{form.recoilImpulse} \cdot M_{\text{casterState}}$$
   *(Where $M_{\text{casterState}}$ scales impulse based on whether the caster is grounded or airborne).*
2. **Multi-Emission Split Scalar ($M_{\text{split}}$):** Prevents multi-slot bursts from trivially multiplying damage efficiency:
   * $1$ emission: $1.0\times$ damage, $1.0\times$ Ink cost.
   * $2$ emissions: $0.75\times$ damage each, $1.25\times$ Ink cost.
   * $3\text{–}4$ emissions: $0.60\times$ damage each, $1.50\times$ Ink cost.

---

## Part 6: Phenomenon Activation Engine & OOP Architecture

### 6.1 Recipe Engine vs. Procedural Fallback
Before assembling a generic procedural phenomenon, the engine checks a prioritized, data-driven **Recipe Table** (avoiding nested `if/else` trees):
1. **Recipe Match:** If the glyph's resolved `elementId`, `formType`, and cardinal pattern match a bespoke recipe entry, spawn the custom hand-crafted phenomenon entity (`entitySpawnId`) with its special overrides.
2. **Procedural Fallback:** If no recipe matches, pass the resolved slots directly to `PhenomenonAssembler.assemble()` to generate standard modular phenomenon instances.

### 6.2 Core Blueprint Contract & Class Hierarchy

```typescript
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface ElementVisualData {
  elementId: string;
  primaryColor: string;
  secondaryColor: string;
  particleVfxKey: string;
  audioBankId?: string;
}

export interface StatusEffectPayload {
  effectType: string;
  tickDamage: number;
  intervalTicks: number;
  durationTicks: number;
  magnitude?: number;
}

export type MovementState =
  | { type: 'STATIONARY'; anchorPoint: Vec3 }
  | { type: 'LINEAR_PROJECTILE'; speed: number; directionVector: Vec3 };

export interface ShapeConfiguration {
  shapeType: 'SPHERE' | 'RING_VORTEX' | 'LANCE_RAY';
  radius: number;
  penetrationCount: number; // 1 = single hit, N = pierces N, Infinity = persistent
}

/** Output contract emitted by the PhenomenonAssembler */
export interface IPhenomenonBlueprint {
  name: string;
  movement: MovementState;
  shape: ShapeConfiguration;
  baseHitDamage: number;
  damageCategory: 'THERMAL' | 'SPIRITUAL' | 'KINETIC';
  statusPayloads: StatusEffectPayload[];
  visual: ElementVisualData;
  lifetimeTicks: number;
}
```

#### `BasePhenomenon` & Subclasses
All instantiated phenomena inherit from `BasePhenomenon`, which manages lifecycle, discrete ticking, and collision/penetration rules:

```typescript
export abstract class BasePhenomenon {
  public readonly blueprint: IPhenomenonBlueprint;
  public currentPosition: Vec3;
  public movementState: MovementState;

  protected elapsedTicks: number = 0;
  protected remainingLifetimeTicks: number;
  protected penetrationRemaining: number;
  protected isDestroyed: boolean = false;

  constructor(blueprint: IPhenomenonBlueprint, spawnOrigin: Vec3) {
    this.blueprint = blueprint;
    this.movementState = blueprint.movement;
    this.remainingLifetimeTicks = blueprint.lifetimeTicks;
    this.penetrationRemaining = blueprint.shape.penetrationCount;
    this.currentPosition = blueprint.movement.type === 'STATIONARY'
      ? { ...blueprint.movement.anchorPoint }
      : { ...spawnOrigin };
  }

  /** Driven by the engine's fixed 10 Hz tick loop */
  public tick(): void {
    if (this.isDestroyed) return;
    this.elapsedTicks++;
    this.remainingLifetimeTicks--;

    this.updateMovement();
    this.onTickPeriodic();

    if (this.remainingLifetimeTicks <= 0) {
      this.dissipate();
    }
  }

  protected abstract updateMovement(): void;
  protected abstract onTickPeriodic(): void;

  public handleEntityOverlap(target: CombatEntity): void {
    if (this.isDestroyed) return;

    target.applyDamage(
      this.blueprint.baseHitDamage,
      this.blueprint.visual.elementId,
      this.blueprint.damageCategory
    );

    for (const status of this.blueprint.statusPayloads) {
      target.attachStatusEffect({
        ...status,
        remainingTicks: status.durationTicks,
      });
    }

    if (this.penetrationRemaining !== Infinity) {
      this.penetrationRemaining--;
      if (this.penetrationRemaining <= 0) {
        this.dissipate();
      }
    }
  }

  public dissipate(): void {
    this.isDestroyed = true;
    this.onDissipate();
  }

  protected onDissipate(): void {
    // Emit dissipation VFX/SFX from this.blueprint.visual
  }
}

export class StationaryZonePhenomenon extends BasePhenomenon {
  protected updateMovement(): void {
    // Anchored at movementState.anchorPoint
  }

  protected onTickPeriodic(): void {
    // Query entities inside blueprint.shape.radius and apply periodic ticks
    // whenever (this.elapsedTicks % status.intervalTicks === 0)
  }
}

export class ProjectilePhenomenon extends BasePhenomenon {
  protected updateMovement(): void {
    if (this.movementState.type !== 'LINEAR_PROJECTILE') return;
    const step = this.movementState.speed * GAME_TICK_CONFIG.TICK_DELTA_SEC;
    this.currentPosition.x += this.movementState.directionVector.x * step;
    this.currentPosition.y += this.movementState.directionVector.y * step;
    this.currentPosition.z += this.movementState.directionVector.z * step;
  }

  protected onTickPeriodic(): void {
    // Emit trail particles using this.blueprint.visual
  }
}
```

### 6.3 `PhenomenonAssembler` Output
Because cardinal combinations can produce split or radial emissions, the assembler returns both the spawned array of phenomena and the net caster recoil vector:

```typescript
export interface AssemblyResult {
  phenomena: BasePhenomenon[];
  casterRecoilImpulse: Vec3;
  inkCostMultiplier: number;
}
```

1. Resolve cardinal slots via `DirectionalResolver` into emission plans and `rawRecoilVector`.
2. Check the **Recipe Engine** for bespoke overrides; otherwise proceed with procedural assembly.
3. For each emission in the plan, build an `IPhenomenonBlueprint` combining:
   * **Effector** (live SQL-resolved `statusPayloads`, `baseHitDamage`, `damageCategory`, and `ElementVisualData` with any `visualThemeOverride`),
   * **Form** (`shapeType`, `radius`, `penetrationCount`, combat/tick multipliers, `recoilImpulse`),
   * **Position** (`movementState`, spawn offset or velocity vector),
   * **Split Scalar** (scaled by emission count).
4. Instantiate `StationaryZonePhenomenon` or `ProjectilePhenomenon` per emission and return the `AssemblyResult`.