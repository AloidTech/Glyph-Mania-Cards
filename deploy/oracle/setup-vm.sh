#!/usr/bin/env bash
set -euo pipefail

echo "==> Installing Docker Engine & Docker Compose plugin..."
if ! command -v docker >/dev/null 2>&1; then
  sudo apt-get update -y
  sudo apt-get install -y ca-certificates curl gnupg

  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg

  ARCH="$(dpkg --print-architecture)"
  CODENAME="$(. /etc/os-release && echo "${VERSION_CODENAME}")"
  echo "deb [arch=${ARCH} signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu ${CODENAME} stable" | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null

  sudo apt-get update -y
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  echo "    Docker is already installed."
fi

if ! groups "$USER" | grep -qw docker; then
  echo "==> Adding $USER to docker group..."
  sudo usermod -aG docker "$USER"
  ADDED_DOCKER_GROUP=1
else
  ADDED_DOCKER_GROUP=0
fi

echo "==> Opening TCP ports 80 and 443 in OS firewall..."
if command -v ufw >/dev/null 2>&1 && sudo ufw status | grep -q "Status: active"; then
  sudo ufw allow 80/tcp
  sudo ufw allow 443/tcp
  sudo ufw allow 443/udp
fi

# Oracle Cloud Ubuntu images include a default REJECT rule in INPUT.
# Insert ACCEPT rules BEFORE the first REJECT rule so Caddy can receive HTTP/HTTPS traffic.
add_iptables_accept() {
  local port="$1"
  if sudo iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null; then
    return 0
  fi
  local reject_line
  reject_line="$(sudo iptables -L INPUT --line-numbers -n | awk '/REJECT/ { print $1; exit }')"
  if [[ -n "$reject_line" ]]; then
    sudo iptables -I INPUT "$reject_line" -p tcp --dport "$port" -m state --state NEW -j ACCEPT
  else
    sudo iptables -A INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT
  fi
}

add_iptables_accept 80
add_iptables_accept 443

if command -v netfilter-persistent >/dev/null 2>&1; then
  sudo netfilter-persistent save
else
  echo "==> Installing iptables-persistent to persist firewall rules across reboots..."
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent
  sudo netfilter-persistent save
fi

echo ""
echo "Setup complete!"
if [[ "$ADDED_DOCKER_GROUP" -eq 1 ]]; then
  echo "IMPORTANT: Log out and back in (or run: newgrp docker) so your shell picks up the docker group."
fi
echo ""
echo "Next steps:"
echo "  1. cd deploy/oracle"
echo "  2. cp .env.oracle.example .env.oracle"
echo "  3. Edit .env.oracle with your API_DOMAIN, ALLOWED_ORIGINS, and SESSION_SECRET"
echo "     (generate SESSION_SECRET with: openssl rand -hex 32)"
echo "  4. docker compose up -d --build"
echo "  5. curl https://<YOUR_API_DOMAIN>/healthz"
