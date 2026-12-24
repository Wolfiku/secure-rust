#!/bin/sh
# Runs inside the throwaway WSL system sr-test and nowhere else.
set -eu
[ "$(cat /etc/sr-test 2>/dev/null)" = throwaway ] || { echo 'not the test system' >&2; exit 1; }
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq systemd-container debootstrap ubuntu-keyring python3 zstd curl openssl expect >/dev/null 2>&1
mkdir -p /srv/base
base() {
    name=$1 suite=$2 mirror=$3 keyring=$4 components=$5
    [ -f "/srv/base/$name/.ready" ] && return 0
    rm -rf "/srv/base/$name"
    debootstrap --variant=minbase --keyring="$keyring" --components="$components" \
        --include=systemd,systemd-sysv,dbus,curl,openssl,ca-certificates,iproute2,procps,passwd,util-linux,sudo \
        "$suite" "/srv/base/$name" "$mirror" >"/srv/base/$name.log" 2>&1 ||
        { echo "$name failed"; tail -5 "/srv/base/$name.log"; return 1; }
    touch "/srv/base/$name/.ready"
}
D=/usr/share/keyrings/debian-archive-keyring.gpg
U=/usr/share/keyrings/ubuntu-archive-keyring.gpg
base debian13 trixie http://deb.debian.org/debian "$D" main &
base debian12 bookworm http://deb.debian.org/debian "$D" main &
wait
for suite in noble resolute; do
    [ -e "/usr/share/debootstrap/scripts/$suite" ] || ln -s gutsy "/usr/share/debootstrap/scripts/$suite"
done
base ubuntu2404 noble http://archive.ubuntu.com/ubuntu "$U" main,universe &
base ubuntu2604 resolute http://archive.ubuntu.com/ubuntu "$U" main,universe &
wait
for name in debian13 debian12 ubuntu2404 ubuntu2604; do
    if [ -f "/srv/base/$name/.ready" ]; then
        printf '%s: ' "$name"
        chroot "/srv/base/$name" openssl version
        chroot "/srv/base/$name" sh -c '. /etc/os-release; echo "  $PRETTY_NAME, $(systemctl --version | head -1)"'
    fi
done
du -sh /srv/base
