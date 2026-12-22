#!/usr/bin/env bash
# Corresponding source and build instructions: /downloads/agent/palsproxy-agent-source.tar.gz
set +x
set -euo pipefail

install_agent() {
set -euo pipefail
umask 077
origin=$1
machine=$2
token=$3
set --
for tool in systemctl useradd runuser curl tar sha256sum; do command -v "$tool" >/dev/null; done
case "$(uname -sm)" in
  'Linux x86_64') arch=amd64; digest=@AMD64@ ;;
  'Linux aarch64'|'Linux arm64') arch=arm64; digest=@ARM64@ ;;
  *) echo 'Requires Linux x86_64 or ARM64' >&2; exit 1 ;;
esac
name="palsproxy-agent-$machine"
unit="$name.service"
root="/var/lib/$name"
user="pp-${machine:0:24}"
service="/etc/systemd/system/$unit"
start="ExecStart=$root/releases/current managed --auto-update --config $root/managed.json"
[[ ! -e $root/releases && ! -L $root/releases ]] ||
  { echo "Release directory already exists. Check systemctl status $unit" >&2; exit 1; }
if [[ $token == enable-updates ]]; then
  [[ -f $service && ! -L $service && -d $root && ! -L $root &&
     $(stat -c %u "$service") == 0 && $(stat -c %u "$root") == 0 &&
     -f $root/enrolled && -f $root/palsproxy-agent && ! -L $root/palsproxy-agent &&
     $(id -u "$user") != 0 && $(getent passwd "$user" | cut -d: -f6) == "$root" ]] &&
    grep -Fxq "User=$user" "$service" &&
    grep -Fxq "Environment=PALSPROXY_PANEL_ORIGIN=$origin" "$service" &&
    grep -Fxq -e "ExecStart=$root/palsproxy-agent managed --config $root/managed.json" \
      -e "ExecStart=$root/palsproxy-agent supervise --config $root/managed.json" "$service" ||
    { echo "Cannot verify the original one-click installation. No changes made." >&2; exit 1; }
elif [[ -e $service || -e $root/enrolled ]]; then
  echo "Already installed. Check systemctl status $unit" >&2
  exit 1
fi
install -d -m 0711 "$root"
cd "$root"
tmp=$(mktemp -d "$root/.install.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
file="palsproxy-agent-linux-$arch.tar.gz"
curl --proto '=https' -fsS "$origin/downloads/agent/sha256/$digest/$file" -o "$tmp/$file"
(cd "$tmp" && printf '%s  %s\n' "$digest" "$file" | sha256sum -c -)
tar -xzf "$tmp/$file" -C "$tmp"
if ! id "$user" >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "$root" --no-create-home --shell /usr/sbin/nologin "$user"
fi
[[ $(id -u "$user") != 0 && $(getent passwd "$user" | cut -d: -f6) == "$root" ]] || exit 1
export PALSPROXY_PANEL_ORIGIN="$origin"
chmod 0711 "$tmp"
chmod 0755 "$tmp/palsproxy-agent"
mkdir "$tmp/releases"
mv "$tmp/$file" "$tmp/releases/a.tar.gz"
chmod 0644 "$tmp/releases/a.tar.gz"
ln -s a "$tmp/releases/current"
cat > "$tmp/runtime" <<UNIT
$start
Type=notify
NotifyAccess=main
TimeoutStartSec=50s
TimeoutStopSec=10s
WatchdogSec=50s
WatchdogSignal=SIGKILL
Restart=always
RestartSec=2s
UNIT
if [[ $token == enable-updates ]]; then
  # Keep local service settings and leave the old executable untouched.
  runuser -u "$user" -- "$tmp/palsproxy-agent" managed --check --config "$root/managed.json"
  cp "$service" "$tmp/original.service"
  sed -E -e "/^ExecStart=/r $tmp/runtime" \
    -e '/^(ExecStart|Type|NotifyAccess|TimeoutStartSec|TimeoutStopSec|WatchdogSec|WatchdogSignal|Restart|RestartSec|KillMode)=/d' \
    "$service" > "$tmp/$unit"
else
  cat > "$tmp/$unit" <<UNIT
[Unit]
Description=PalsProxy Agent $machine
Wants=network-online.target
After=network-online.target

[Service]
User=$user
WorkingDirectory=$root
Environment=PALSPROXY_PANEL_ORIGIN=$origin
$(cat "$tmp/runtime")
UMask=0077
NoNewPrivileges=yes
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT
  install -d -o "$user" -m 0700 identity usage certificates
  cat > "$tmp/managed.json" <<JSON
{"machine_id":"$machine","identity_dir":"$root/identity","usage_dir":"$root/usage","issued_certificate_ca":"system","certificate_dir":"$root/certificates","certificates":{"main":{"certificate":"fullchain.pem","private_key":"privkey.pem"}}}
JSON
  install -o "$user" -m 0600 "$tmp/managed.json" managed.json
  PALSPROXY_ENROLLMENT_TOKEN="$token" runuser -u "$user" -- "$tmp/palsproxy-agent" enroll --identity-dir "$root/identity"
  touch enrolled
fi
unset token
mv "$tmp/palsproxy-agent" "$tmp/releases/a"
chown "$user" "$tmp/releases"
mv -T "$tmp/releases" "$root/releases"

if [[ -f $tmp/original.service ]]; then
  # A single restart switches the systemd entry. Keep the original service
  # available if startup fails or the new process exits during observation.
  restore_service() {
    echo "Migration failed. Restoring the original service." >&2
    systemctl stop "$unit"
    install -m 0644 "$tmp/original.service" "$service"
    systemctl daemon-reload
    mv -T "$root/releases" "$tmp/failed"
    systemctl restart "$unit"
  }
  trap 'restore_service; rm -rf "$tmp"' EXIT
  install -m 0644 "$tmp/$unit" "$service"
  systemctl daemon-reload
  systemctl restart "$unit"
  pid=$(systemctl show -p MainPID --value "$unit")
  [[ $pid -gt 0 ]]
  echo "Checking the new Agent for 70 seconds..."
  sleep 70
  systemctl is-active --quiet "$unit"
  [[ $(systemctl show -p MainPID --value "$unit") == "$pid" ]]
  trap 'rm -rf "$tmp"' EXIT
  echo "Single-process Agent started. Check the version and logs in the panel."
  return
fi
install -m 0644 "$tmp/$unit" "$service"
echo "Paired. To retry startup: systemctl daemon-reload && systemctl enable --now $unit"
systemctl daemon-reload
systemctl enable --now "$unit"
systemctl is-enabled --quiet "$unit"
systemctl is-active --quiet "$unit"
echo "Started and enabled $unit. Check logs: journalctl -u $unit"
}

uninstall_agent() {
  set -euo pipefail
  umask 077
  local name="palsproxy-agent-$1" user="pp-${1:0:24}"
  local unit="$name.service" root="/var/lib/$name" service="/etc/systemd/system/$name.service" backup
  [[ -f $service && ! -L $service && -d $root && ! -L $root &&
     $(stat -c %u "$service") == 0 && $(stat -c %u "$root") == 0 &&
     $(id -u "$user") != 0 && $(getent passwd "$user" | cut -d: -f6) == "$root" ]] &&
    grep -Fxq "User=$user" "$service" &&
    grep -Fxq -e "ExecStart=$root/releases/current managed --auto-update --config $root/managed.json" \
      -e "ExecStart=$root/palsproxy-agent managed --config $root/managed.json" \
      -e "ExecStart=$root/palsproxy-agent supervise --config $root/managed.json" "$service" ||
    { echo "Cannot verify installed service $unit. No changes made." >&2; exit 1; }
  command -v userdel >/dev/null
  backup=$(mktemp -d "/var/lib/$name.backup.XXXXXXXX")
  systemctl disable --now "$unit"
  mv "$root" "$backup/data"
  mv "$service" "$backup/$unit"
  echo "Agent files backed up in $backup"
  systemctl daemon-reload
  userdel "$user"
  echo "Removed $unit"
}

# Consume the full script before starting installation. Never pass the token to sudo argv.
start_install() {
  if [[ $# == 2 && $1 == uninstall && $2 =~ ^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$ ]]; then
    [[ -d /run/systemd/system ]] || exit 1
    if (( EUID == 0 )); then
      uninstall_agent "$2"
    else
      { declare -f uninstall_agent; printf 'uninstall_agent %q\n' "$2"; } | sudo -- bash -s
    fi
    return
  fi
  [[ $# == 3 && $1 =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?$ && $2 =~ ^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$ && ( $3 == enable-updates || $3 =~ ^pe_[A-Za-z0-9_-]{64}$ ) ]] || exit 2
  [[ -d /run/systemd/system ]] || { echo 'Requires Linux running systemd' >&2; exit 1; }
  if (( EUID == 0 )); then
    install_agent "$@"
  else
    { declare -f install_agent; printf 'install_agent %q %q %q\n' "$@"; } | sudo -- bash -s
  fi
}
start_install "$@"
