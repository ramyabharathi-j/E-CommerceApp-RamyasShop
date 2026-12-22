#!/usr/bin/env bash
# One-time preparation of a fresh Ubuntu 24.04 server (for example an AWS Lightsail instance).
# Installs Docker Engine with the compose plugin and adds swap space.
#
#   bash deploy/setup-server.sh
#
# Run it as the normal login user (ubuntu on Lightsail); it uses sudo where needed.
# It is safe to run again.
set -euo pipefail

SWAP_SIZE=${SWAP_SIZE:-2G}

echo "==> Updating packages"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo apt-get install -y ca-certificates curl git

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker Engine from Docker's apt repository"
  sudo install -m 0755 -d /etc/apt/keyrings
  sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  sudo chmod a+r /etc/apt/keyrings/docker.asc
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    | sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
else
  echo "==> Docker is already installed"
fi
sudo systemctl enable --now docker

if ! id -nG "$USER" | grep -qw docker; then
  sudo usermod -aG docker "$USER"
  ADDED_TO_GROUP=1
fi

# Building the images (npm install, TypeScript, Vite) can need more memory than a small server has.
if ! swapon --show | grep -q /swapfile; then
  echo "==> Adding ${SWAP_SIZE} swap file"
  sudo fallocate -l "$SWAP_SIZE" /swapfile
  sudo chmod 600 /swapfile
  sudo mkswap /swapfile
  sudo swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
  echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf >/dev/null
  sudo sysctl -p /etc/sysctl.d/99-swappiness.conf >/dev/null
else
  echo "==> Swap already present"
fi

echo
docker --version || true
sudo docker compose version
free -h
echo
if [[ "${ADDED_TO_GROUP:-0}" == 1 ]]; then
  echo "Done. Log out and back in (exit, then ssh again) so you can run docker without sudo."
else
  echo "Done."
fi
