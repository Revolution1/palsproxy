#!/bin/sh
# Replace the initial shell before downloading the binary. Only the short-lived
# bootstrap has the code in its arguments. Pass it to the installer on fd 3.
set +x
[ "$#" -eq 3 ] || { echo "expected site, device ID and pairing code" >&2; exit 1; }
exec sh -s -- "$1" "$2" 3<<PAIR <<'INSTALL'
$3
PAIR
set +x
set -eu
IFS= read -r pairing_code <&3
exec 3<&-
umask 077
die() { echo "pp-egress: $*" >&2; exit 1; }

install_egress() {
  [ "${#pairing_code}" = 67 ] || die "invalid pairing code"
  case "$pairing_code" in *[!A-Za-z0-9_-]*) die "invalid pairing code" ;; px_*) ;; *) die "invalid pairing code" ;; esac
  origin=$1
  id=$2
  [ "$(id -u)" = 0 ] || die "run this command as root"
  [ "$(uname -s)" = Linux ] || die "expected Linux"
  case "$origin" in *[!a-zA-Z0-9.:/-]*) die "invalid origin" ;; esac
  echo "$origin" | grep -Eq '^https://[a-zA-Z0-9.-]+(:[0-9]+)?$' || die "expected HTTPS origin"
  case "$id" in *[!a-f0-9-]*) die "invalid device ID" ;; esac
  echo "$id" | grep -Eq '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' || die "invalid device ID"
  case "$(uname -m)" in
    x86_64) arch=amd64; digest=@AMD64@ ;;
    aarch64|arm64) arch=arm64; digest=@ARM64@ ;;
    *) die "expected amd64 or arm64" ;;
  esac
  service="pp-egress-$id"
  root="/var/lib/$service"
  user="ppe-${id%%-*}"
  if [ -d /run/systemd/system ] && command -v systemctl >/dev/null; then
    manager=systemd
    unit="/etc/systemd/system/$service.service"
  elif [ -d /run/openrc ] && command -v rc-service >/dev/null; then
    manager=openrc
    unit="/etc/init.d/$service"
    for tool in openrc-run rc-update supervise-daemon; do
      command -v "$tool" >/dev/null || die "missing $tool"
    done
  else
    die "automatic setup requires systemd or OpenRC. Choose Manual setup in PalsProxy."
  fi
  command -v sha256sum >/dev/null || die "missing sha256sum"
  nologin=$(command -v nologin || echo /bin/false)
  if command -v useradd >/dev/null; then
    account_tool=useradd
  elif command -v adduser >/dev/null && adduser --help 2>&1 | grep -q BusyBox; then
    account_tool=adduser
  else
    die "missing useradd or BusyBox adduser"
  fi
  # Re-pair only our own installation of this device.
  if [ -e "$root" ] || [ -L "$root" ] || [ -e "$unit" ] || [ -L "$unit" ] || id "$user" >/dev/null 2>&1; then
    [ -d "$root" ] && [ ! -L "$root" ] && [ "$(stat -c %u "$root")" = 0 ] &&
      [ -f "$unit" ] && [ ! -L "$unit" ] && grep -Fxq "# PP $origin $id" "$unit" &&
      [ "$(id -u "$user")" != 0 ] && [ "$(awk -F: -v u="$user" '$1==u {print $6}' /etc/passwd)" = "$root" ] ||
      die "existing files or user conflict with $service"
  fi
  tmp=$(mktemp -d /var/lib/.pp-egress.XXXXXXXX)
  trap 'rm -rf "$tmp"' EXIT
  trap 'exit 1' HUP INT TERM
  url="$origin/downloads/egress/pp-egress-linux-$arch"
  if command -v curl >/dev/null; then
    curl -fsS "$url" -o "$tmp/pp-egress"
  else
    wget -O "$tmp/pp-egress" "$url"
  fi
  printf '%s  %s\n' "$digest" "$tmp/pp-egress" | sha256sum -c - || die "checksum mismatch"
  chmod 755 "$tmp/pp-egress"
  if [ "$manager" = systemd ]; then
    cat >"$tmp/service" <<UNIT
# PP $origin $id
[Unit]
Description=PalsProxy subscription fetch proxy
After=network.target

[Service]
User=$user
ExecStart=$root/pp-egress -config $root/device.json
Restart=always
RestartSec=5s
NoNewPrivileges=yes
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
    chmod 644 "$tmp/service"
  else
    cat >"$tmp/service" <<UNIT
#!$(command -v openrc-run)
# PP $origin $id
description="PalsProxy subscription fetch proxy"
supervisor=supervise-daemon
command="$root/pp-egress"
command_args="-config $root/device.json"
command_user="$user"
respawn_delay=5
depend() {
  after net
}
UNIT
    chmod 755 "$tmp/service"
  fi
  printf '%s\n' "$pairing_code" | "$tmp/pp-egress" -pair-only -site "$origin" -config "$tmp/device.json"
  unset pairing_code
  if [ -f "$unit" ]; then
    if [ "$manager" = systemd ]; then
      systemctl stop "$service.service"
    elif rc-service "$service" status >/dev/null 2>&1; then
      rc-service "$service" stop
    fi
  else
    if [ "$account_tool" = useradd ]; then
      useradd -r -M -d "$root" -s "$nologin" "$user"
    else
      adduser -S -D -H -h "$root" -s "$nologin" "$user"
    fi
    mkdir -m 755 "$root"
  fi
  chown "$user" "$tmp/device.json"
  mv "$tmp/pp-egress" "$root/pp-egress"
  mv "$tmp/device.json" "$root/device.json"
  mv "$tmp/service" "$unit"
  if [ "$manager" = systemd ]; then
    echo "Paired. To retry startup: systemctl daemon-reload && systemctl enable --now $service.service"
    systemctl daemon-reload
    systemctl enable --now "$service.service"
    systemctl is-enabled --quiet "$service.service"
    systemctl is-active --quiet "$service.service"
  else
    echo "Paired. To retry startup: rc-update add $service default && rc-service $service start"
    rc-update add "$service" default
    rc-service "$service" start
    rc-service "$service" status
  fi
  echo "Started $service and enabled it at boot. Check the server's online status in PalsProxy."
}

install_egress "$@"
INSTALL
