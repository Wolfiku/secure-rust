#!/bin/sh
# Secure Rust @NAME@ @VERSION@: install, update, repair or remove.
# Everything is inside functions and only the last line starts it, so an interrupted download
# does nothing.

NAME='@NAME@'
SHORT='@SHORT@'
VERSION='@VERSION@'
DEFAULT_PORT='@PORT@'
REPOSITORY='@REPOSITORY@'
SCRIPT_URL='https://wolfikuproduction.de/@PATH@/install.sh'
RELEASE_KEY='@KEY@'
# Only for the program with several apps, empty for the others.
ALL_APPS='@APPS@'

BIN="/usr/local/bin/$SHORT"
UNIT="$SHORT.service"
UNIT_FILE="/etc/systemd/system/$UNIT"
DEFAULTS="/etc/default/$SHORT"

# ---------------------------------------------------------------- output

setup_output() {
    RUST='' LIGHT='' DIM='' GREEN='' BOLD='' RESET=''
    LIVE=no
    if [ -t 1 ]; then
        LIVE=yes
        if [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != dumb ]; then
            esc=$(printf '\033')
            RUST="${esc}[38;5;166m" LIGHT="${esc}[97m" DIM="${esc}[38;5;245m"
            GREEN="${esc}[38;5;72m" BOLD="${esc}[1m" RESET="${esc}[0m"
        fi
    fi
    OPEN_STEP=no
}

banner() {
    [ "$LIVE" = yes ] || return 0
    size=$(stty size </dev/tty 2>/dev/null) || return 0
    [ "${size#* }" -ge @BANNER_WIDTH@ ] || return 0
    printf '\n'
@BANNER@
    printf '\n'
}

say() { printf '%s\n' "$*"; }
note() { printf '%s%s%s\n' "$DIM" "$*" "$RESET"; }
title() { printf '\n%s%s%s\n\n' "$BOLD" "$*" "$RESET"; }
step_title() {
    STEP_NUMBER=$((STEP_NUMBER + 1))
    printf '\n%s%s/%s%s %s%s%s\n\n' "$RUST" "$STEP_NUMBER" "$STEPS" "$RESET" "$BOLD" "$1" "$RESET"
}

# Pads by characters. printf counts bytes, which would shift every line with an umlaut.
pad() {
    count=$(printf '%s' "$1" | LC_ALL=C tr -d '\200-\277' | wc -c)
    printf '%s' "$1"
    while [ "$count" -lt "$2" ]; do
        printf ' '
        count=$((count + 1))
    done
}

row() {
    case $1 in
        ok) color=$GREEN ;;
        *) color=$RUST ;;
    esac
    printf '%s%s%s %s %s%s%s\n' "$color" "$(pad "$1" 7)" "$RESET" "$(pad "$2" 18)" "$DIM" "$3" "$RESET"
}

fact() { printf '%s%s%s %s\n' "$DIM" "$(pad "$1" 18)" "$RESET" "$2"; }
choice() { printf '%s%s%s   %s %s%s%s\n' "$RUST" "$1" "$RESET" "$(pad "$2" 16)" "$DIM" "$3" "$RESET"; }

begin() {
    STEP=$1
    if [ "$LIVE" = yes ]; then
        printf '%s%s%s %s' "$RUST" "$(pad ... 7)" "$RESET" "$STEP"
        OPEN_STEP=yes
    fi
}

done_step() {
    if [ "$LIVE" = yes ]; then printf '\r'; fi
    printf '%s%s%s %s\n' "$GREEN" "$(pad ok 7)" "$RESET" "${1:-$STEP}"
    OPEN_STEP=no
}

close_step() {
    if [ "$OPEN_STEP" = yes ]; then printf '\n'; fi
    OPEN_STEP=no
}

fail() {
    close_step
    printf '%s%s%s %s\n' "$RUST" "$(pad Fehler 7)" "$RESET" "$1" >&2
    shift
    if [ $# -gt 0 ]; then printf '\n%s\n' "$*" >&2; fi
    exit 1
}

# ---------------------------------------------------------------- input

# The standard input is the script itself, so answers come from the terminal.
open_terminal() {
    [ "$YES" = no ] || return 0
    if ! (: </dev/tty) 2>/dev/null; then
        fail 'Es gibt kein Terminal für Rückfragen.' \
            "Ohne Rückfragen installieren: curl -fsSL $SCRIPT_URL | sudo sh -s -- --yes --domain ADRESSE"
    fi
    exec 3</dev/tty
}

read_answer() {
    ANSWER=''
    IFS= read -r ANSWER <&3 || exit 130
}

# ask LABEL DEFAULT: Enter keeps the default, a single minus empties it.
ask() {
    if [ -n "$2" ]; then hint=" [$2]"; else hint=''; fi
    printf '%s%s%s%s: ' "$(pad "$1" 12)" "$DIM" "$hint" "$RESET"
    read_answer
    case $ANSWER in
        '') ANSWER=$2 ;;
        -) ANSWER='' ;;
    esac
}

press_enter() {
    printf '\n%sEnter%s %s   %sStrg+C%s abbrechen ' "$RUST" "$RESET" "$1" "$BOLD" "$RESET"
    read_answer
}

confirm() {
    while :; do
        printf '\n%s %sJ%s %s   %sN%s abbrechen: ' "$1" "$RUST" "$RESET" "$2" "$BOLD" "$RESET"
        read_answer
        case $ANSWER in
            j | J | ja | Ja) return 0 ;;
            n | N | nein | Nein) return 1 ;;
        esac
    done
}

# ---------------------------------------------------------------- leaving

cleanup() {
    code=$?
    trap '' INT TERM HUP
    trap - EXIT
    close_step
    if [ "$code" -ne 0 ]; then
        case $CHANGING in
            install) undo_install ;;
            update) undo_update ;;
            remove) say "Das Entfernen wurde unterbrochen. Führe es noch einmal aus: sudo sh install.sh --uninstall" >&2 ;;
            *) if [ "$code" -eq 130 ]; then
                printf '\nAbgebrochen. An deinem Server wurde nichts geändert.\n' >&2
            fi ;;
        esac
    fi
    [ -z "$WORK" ] || rm -rf -- "$WORK"
    exit "$code"
}

undo_install() {
    printf '\nDie Installation wird zurückgenommen.\n' >&2
    if [ "$MADE_UNIT" = yes ]; then
        systemctl disable --now "$UNIT" >/dev/null 2>&1
        rm -f -- "$UNIT_FILE"
        systemctl daemon-reload >/dev/null 2>&1
        systemctl reset-failed "$UNIT" >/dev/null 2>&1
    fi
    if [ "$MADE_BIN" = yes ]; then rm -f -- "$BIN" "$BIN.new"; fi
    if [ "$MADE_DEFAULTS" = yes ]; then rm -f -- "$DEFAULTS"; fi
    if [ "$MADE_DATA" = yes ]; then
        rm -rf -- "$NEW_FOLDER"
    elif [ "$FILLED_DATA" = yes ]; then
        # The empty folder was there before, only its new contents go.
        find "$DATA" -mindepth 1 -delete
        chown root:root "$DATA"
    elif [ "$SAVED" = yes ]; then
        put_state_back
        chown -R root:root "$DATA"
    fi
    if [ "$MADE_USER" = yes ]; then remove_user; fi
    printf 'Alles aus diesem Lauf ist wieder entfernt.\n' >&2
}

undo_update() {
    printf '\nDie bisherige Fassung wird wiederhergestellt.\n' >&2
    systemctl stop "$UNIT" >/dev/null 2>&1
    if [ -f "$BIN.old" ]; then mv -f -- "$BIN.old" "$BIN"; fi
    # As long as both names mean the same file, mv leaves both.
    rm -f -- "$BIN.old" "$BIN.new"
    if [ -f "$WORK/unit.old" ]; then cp -p -- "$WORK/unit.old" "$UNIT_FILE"; fi
    if [ "$SAVED" = yes ]; then put_state_back; fi
    systemctl daemon-reload >/dev/null 2>&1
    systemctl reset-failed "$UNIT" >/dev/null 2>&1
    systemctl start "$UNIT" >/dev/null 2>&1
    if wait_for_answer ''; then
        printf '%s %s läuft wieder. Deine Daten sind unverändert.\n' "$NAME" "$INSTALLED" >&2
    else
        printf 'Auch die bisherige Fassung antwortet nicht. Mehr dazu: journalctl -u %s\n' "$UNIT" >&2
    fi
}

# The database is copied while the service stands still. New versions may change its format, and
# this copy is exactly what the old version left behind.
save_state() {
    STATE="$DATA/.vorher"
    rm -rf -- "$STATE"
    mkdir -m 700 -- "$STATE" || return 1
    for file in data.db data.db-wal data.db-shm config.toml; do
        if [ -e "$DATA/$file" ]; then cp -p -- "$DATA/$file" "$STATE/$file" || return 1; fi
    done
    SAVED=yes
}

put_state_back() {
    rm -f -- "$DATA/data.db" "$DATA/data.db-wal" "$DATA/data.db-shm"
    for file in data.db data.db-wal data.db-shm config.toml; do
        if [ -e "$STATE/$file" ]; then cp -p -- "$STATE/$file" "$DATA/$file"; fi
    done
    rm -rf -- "$STATE"
    SAVED=no
}

drop_state() {
    if [ "$SAVED" = yes ]; then rm -rf -- "$STATE"; fi
    SAVED=no
}

# ---------------------------------------------------------------- checks

check_system() {
    [ -r /etc/os-release ] || fail 'Dieses Betriebssystem wird nicht unterstützt.' \
        'Nötig ist Linux mit systemd, am besten Debian oder Ubuntu.'
    # shellcheck source=/dev/null
    SYSTEM=$(. /etc/os-release && printf '%s %s' "${NAME:-Linux}" "${VERSION_ID:-}")
    SYSTEM=$(printf '%s' "$SYSTEM" | sed 's/ GNU\/Linux//; s/ *$//')
    case $(uname -m) in
        x86_64 | amd64) ARCH=x86_64 ;;
        aarch64 | arm64) ARCH=aarch64 ;;
        *) fail "Der Prozessor $(uname -m) wird nicht unterstützt." 'Möglich sind x86_64 und aarch64.' ;;
    esac
    SYSTEM="$SYSTEM, $ARCH"
    [ -d /run/systemd/system ] || fail 'systemd läuft hier nicht.' \
        "$NAME braucht systemd, damit es mit dem Server startet."
    for tool in curl openssl sha256sum runuser useradd systemctl awk; do
        command -v "$tool" >/dev/null 2>&1 || fail "$tool fehlt." \
            "Installiere es zuerst, unter Debian und Ubuntu mit: sudo apt install $(package_of "$tool")"
    done
}

package_of() {
    case $1 in
        sha256sum) say coreutils ;;
        runuser) say util-linux ;;
        useradd) say passwd ;;
        systemctl) say systemd ;;
        awk) say mawk ;;
        *) say "$1" ;;
    esac
}

# The nearest folder that exists already.
existing_parent() {
    folder=$1
    while [ ! -d "$folder" ]; do folder=$(dirname -- "$folder"); done
    say "$folder"
}

free_kb() { df -Pk -- "$(existing_parent "$1")" | awk 'NR == 2 { print $4 }'; }

human() {
    awk -v kb="$1" 'BEGIN {
        size = kb * 1024
        if (size >= 1e11) printf "%.0f GB", size / 1e9
        else if (size >= 1e9) { text = sprintf("%.1f GB", size / 1e9); sub(/\./, ",", text); printf "%s", text }
        else if (size >= 1e6) printf "%.0f MB", size / 1e6
        else printf "%.0f KB", size / 1e3
    }'
}

check_space() {
    FREE=$(free_kb "$DATA")
    [ "$FREE" -ge 300000 ] || fail "Zu wenig Speicher: $(human "$FREE") frei." \
        'Für Programm und Datenbank sollten mindestens 300 MB frei sein.'
}

data_size() { du -sk -- "$DATA" 2>/dev/null | awk '{ print $1 }'; }

port_busy() {
    cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk -v port="$(printf ':%04X' "$1")" '
        $4 == "0A" && substr($2, length($2) - 4) == port { found = 1 }
        END { exit !found }'
}

port_owner() {
    command -v ss >/dev/null 2>&1 || return 0
    ss -ltnpH "sport = :$1" 2>/dev/null |
        sed -n 's/.*users:(("\([^"]*\)",pid=\([0-9]*\).*/benutzt von \1 (PID \2)/p' | head -n 1
}

valid_port() {
    case $1 in
        '' | *[!0-9]* | 0* | ??????*) return 1 ;;
    esac
    [ "$1" -ge 1024 ] && [ "$1" -le 65535 ]
}

# 8420 to 8424 belong to the five programs of this series.
free_port() {
    candidate=8430
    while port_busy "$candidate"; do candidate=$((candidate + 1)); done
    say "$candidate"
}

valid_domain() {
    [ -z "$1" ] && return 0
    [ "${#1}" -le 253 ] || return 1
    printf '%s\n' "$1" | grep -Eq '^([A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)*[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(:[0-9]{1,5})?$'
}

# Sets PROBLEM. The service cannot see home folders and temporary folders at all.
valid_data() {
    PROBLEM=''
    case $1 in
        /*) ;;
        *) PROBLEM='Bitte einen vollständigen Pfad angeben, der mit / beginnt.' ;;
    esac
    case $1 in
        *[!A-Za-z0-9/._-]*) PROBLEM='Der Pfad darf keine Leer- und Sonderzeichen enthalten.' ;;
        */../* | */.. | */./* | *//* | */) PROBLEM='Bitte einen einfachen Pfad ohne .. und ohne / am Ende angeben.' ;;
        /home | /home/* | /root | /root/* | /tmp | /tmp/* | /var/tmp | /var/tmp/* | /run | /run/* | /dev/* | /proc/* | /sys/*)
            PROBLEM='Auf diesen Ordner hat der Dienst zum Schutz keinen Zugriff. Nimm zum Beispiel /var/lib, /srv oder /mnt.' ;;
    esac
    if [ -z "$PROBLEM" ] && [ -e "$1" ] && [ ! -e "$1/config.toml" ]; then
        if [ ! -d "$1" ] || [ -n "$(ls -A -- "$1")" ]; then
            PROBLEM="$1 gibt es schon und enthält etwas anderes."
        fi
    fi
    [ -z "$PROBLEM" ]
}

has_old_data() { [ -f "$DATA/config.toml" ]; }

read_config() {
    [ -f "$DATA/config.toml" ] || return 0
    CONFIG_PORT=$(sed -n 's/^port *= *\([0-9]*\).*/\1/p' "$DATA/config.toml")
    CONFIG_DOMAIN=$(sed -n 's/^domain *= *"\([^"]*\)".*/\1/p' "$DATA/config.toml")
}

# ---------------------------------------------------------------- apps

app_name() {
    case $1 in
        notes) say Notes ;;
        gallery) say Gallery ;;
        share) say Share ;;
        files) say Files ;;
    esac
}

app_about() {
    case $1 in
        notes) say 'Notizen in Markdown' ;;
        gallery) say 'Bilder und Alben' ;;
        share) say 'Links, die verfallen' ;;
        files) say 'Dateien und Ordner' ;;
    esac
}

has_app() {
    case ",$1," in
        *",$2,"*) return 0 ;;
    esac
    return 1
}

# Puts the list into the usual order. Returns 1 for unknown names and for an empty list.
sort_apps() {
    SORTED=''
    count=0
    for app in $ALL_APPS; do
        if has_app "$1" "$app"; then
            SORTED="$SORTED${SORTED:+,}$app"
            count=$((count + 1))
        fi
    done
    [ "$count" -gt 0 ] && [ "$count" -eq "$(printf '%s\n' "$1" | awk -F, '{ print NF }')" ]
}

app_names() {
    names=''
    for app in $ALL_APPS; do
        if has_app "$1" "$app"; then names="$names${names:+, }$(app_name "$app")"; fi
    done
    say "$names"
}

toggle_app() {
    if has_app "$APPS" "$1"; then
        APPS=$(printf ',%s,' "$APPS" | sed "s/,$1,/,/; s/^,//; s/,$//")
    else
        APPS="$APPS${APPS:+,}$1"
    fi
}

ask_apps() {
    while :; do
        number=0
        for app in $ALL_APPS; do
            number=$((number + 1))
            if has_app "$APPS" "$app"; then mark='[x]'; else mark='[ ]'; fi
            printf '%s%s%s   %s  %s %s%s%s\n' "$RUST" "$number" "$RESET" "$mark" \
                "$(pad "$(app_name "$app")" 10)" "$DIM" "$(app_about "$app")" "$RESET"
        done
        printf '\n'
        note 'Nummer tippen schaltet um. Du kannst Apps auch später noch hinzufügen.'
        press_enter weiter
        printf '\n'
        if [ -z "$ANSWER" ]; then
            if [ -n "$APPS" ]; then break; fi
            say 'Mindestens eine App muss ausgewählt sein.'
        fi
        number=0
        for app in $ALL_APPS; do
            number=$((number + 1))
            if [ "$ANSWER" = "$number" ]; then toggle_app "$app"; fi
        done
    done
    sort_apps "$APPS"
    APPS=$SORTED
}

# Which apps are switched on in the installation. Empty if the program cannot tell.
read_apps() {
    [ -n "$ALL_APPS" ] || return 0
    if sort_apps "$("$BIN" apps --data "$DATA" 2>/dev/null)"; then APPS=$SORTED; fi
}

change_apps() {
    before=$APPS
    if [ -n "$OPT_APPS" ]; then
        APPS=$OPT_APPS
    else
        title 'Welche Apps möchtest du benutzen?'
        ask_apps
    fi
    if [ "$APPS" = "$before" ]; then
        say 'Die Auswahl ist unverändert.'
        return 0
    fi
    # The service reads its settings for every request, so it can keep running.
    as_service init --data "$DATA" --apps "$APPS" || fail 'Die Auswahl ließ sich nicht speichern.'
    if systemctl is-active --quiet "$UNIT"; then
        title "Fertig. $NAME läuft."
    else
        title "Gespeichert. $NAME läuft gerade nicht."
    fi
    fact Version "$INSTALLED"
    fact Apps "$(app_names "$APPS")"
    if [ -n "$DOMAIN" ]; then fact Adresse "https://$DOMAIN"; else fact Adresse "http://localhost:$PORT"; fi
    fact Daten 'unverändert'
    printf '\n'
    note 'Inhalte ausgeschalteter Apps bleiben gespeichert.'
}

# ---------------------------------------------------------------- download

fetch() {
    if [ -n "${SR_BASE_URL:-}" ]; then
        curl -fsSL --connect-timeout 15 --retry 2 -o "$WORK/$2" "$1/$2" 2>/dev/null
    else
        curl -fsSL --proto '=https' --tlsv1.2 --connect-timeout 15 --retry 2 \
            -o "$WORK/$2" "$1/$2" 2>/dev/null
    fi
}

# Returns 1 if the server cannot be reached. A wrong signature always ends the script.
fetch_manifest() {
    [ -n "$RELEASE_KEY" ] || fail 'Dieses Skript enthält keinen Schlüssel für die Signatur.' \
        "Lade es neu: $SCRIPT_URL"
    base=${SR_BASE_URL:-https://github.com/$REPOSITORY/releases/latest/download}
    fetch "$base" SHA256SUMS || return 1
    fetch "$base" SHA256SUMS.sig || return 1
    printf '%s\n' "$RELEASE_KEY" >"$WORK/release.pub"
    if ! openssl pkeyutl -verify -pubin -inkey "$WORK/release.pub" -rawin \
        -in "$WORK/SHA256SUMS" -sigfile "$WORK/SHA256SUMS.sig" >/dev/null 2>&1; then
        rm -f -- "$WORK/SHA256SUMS"
        close_step
        printf '%s%s%s Die Signatur stimmt nicht\n' "$RUST" "$(pad Fehler 7)" "$RESET" >&2
        damaged
    fi
    AVAILABLE=$(awk -v short="$SHORT" -v arch="$ARCH" '
        $2 ~ "^" short "-[0-9]+[.][0-9]+[.][0-9]+-" arch "$" {
            split($2, part, "-"); print part[2]; exit
        }' "$WORK/SHA256SUMS")
    [ -n "$AVAILABLE" ] || fail "Für $ARCH gibt es kein Programm in dieser Veröffentlichung."
    # A signature stays valid forever, so an old release could be passed off as the current one.
    for known in "$VERSION" ${INSTALLED:+"$INSTALLED"}; do
        if older "$AVAILABLE" "$known"; then
            fail "Angeboten wird $AVAILABLE, das ist älter als $known." \
                'Aus Sicherheitsgründen wird keine ältere Fassung installiert.'
        fi
    done
    FILE="$SHORT-$AVAILABLE-$ARCH"
}

older() {
    [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -n 1)" = "$1" ]
}

damaged() {
    {
        printf '\nDie Datei ist beschädigt oder wurde verändert. Sie wurde gelöscht und nicht ausgeführt.\n'
        printf 'An deinem Server wurde nichts geändert.\n'
        if [ $# -gt 0 ]; then
            printf '\n'
            fact 'Prüfsumme soll' "$(short_sum "$1")"
            fact 'Prüfsumme ist' "$(short_sum "$2")"
        fi
        printf '\nVersuch es noch einmal. Passiert es wieder, installiere nicht weiter und melde es dem Projekt.\n'
    } >&2
    exit 1
}

short_sum() { printf '%s' "$1" | cut -c 1-16 | sed 's/..../& /g; s/ $//'; }

download() {
    begin "$SHORT $AVAILABLE herunterladen"
    base=${SR_BASE_URL:-https://github.com/$REPOSITORY/releases/download/v$AVAILABLE}
    fetch "$base" "$FILE" || fail 'Der Download ist fehlgeschlagen.' \
        'An deinem Server wurde nichts geändert. Prüfe die Internetverbindung und versuch es noch einmal.'
    done_step "$SHORT $AVAILABLE herunterladen, $(human "$(($(wc -c <"$WORK/$FILE") / 1024))")"
    begin 'Signatur prüfen'
    wanted=$(awk -v file="$FILE" '$2 == file { print $1; exit }' "$WORK/SHA256SUMS")
    actual=$(sha256sum "$WORK/$FILE" | awk '{ print $1 }')
    if [ "$wanted" != "$actual" ]; then
        rm -f -- "$WORK/$FILE"
        close_step
        printf '%s%s%s Die Signatur stimmt nicht\n' "$RUST" "$(pad Fehler 7)" "$RESET" >&2
        damaged "$wanted" "$actual"
    fi
    done_step
}

need_manifest() {
    fetch_manifest || fail 'Die Veröffentlichung ist nicht erreichbar.' \
        'An deinem Server wurde nichts geändert. Prüfe die Internetverbindung und versuch es noch einmal.'
}

# ---------------------------------------------------------------- parts of the installation

# Interrupted in the middle, useradd and userdel leave their lock files in /etc behind.
add_user() (
    trap '' INT TERM HUP
    useradd --system --user-group --no-create-home --home-dir "$DATA" \
        --shell /usr/sbin/nologin "$SHORT" >/dev/null 2>&1
)

remove_user() (
    trap '' INT TERM HUP
    userdel "$SHORT" >/dev/null 2>&1
)

as_service() { runuser -u "$SHORT" -- "$BIN" "$@"; }

place_program() {
    install -m 755 -o root -g root -- "$WORK/$FILE" "$BIN.new" || return 1
    "$BIN.new" --version >/dev/null 2>&1 || return 1
    mv -f -- "$BIN.new" "$BIN"
}

write_defaults() {
    printf '# Written by the installer. The command %s reads it to find the data.\nSR_DATA=%s\n' \
        "$SHORT" "$DATA" >"$DEFAULTS"
}

write_unit() {
    cat >"$UNIT_FILE" <<EOF
[Unit]
Description=Secure Rust $NAME
After=network.target

[Service]
Type=exec
User=$SHORT
Group=$SHORT
ExecStart=$BIN serve --data $DATA
Restart=on-failure
RestartSec=2
UMask=0077

NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ReadWritePaths=$DATA
CapabilityBoundingSet=
AmbientCapabilities=
SystemCallFilter=@system-service
SystemCallFilter=~@privileged @resources
SystemCallErrorNumber=EPERM
SystemCallArchitectures=native
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
ProtectClock=yes
ProtectControlGroups=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectProc=invisible
ProcSubset=pid
RemoveIPC=yes

[Install]
WantedBy=multi-user.target
EOF
}

# wait_for_answer VERSION: only the expected version counts, an empty one accepts any.
wait_for_answer() {
    read_config
    tries=0
    while [ "$tries" -lt 60 ]; do
        answer=$(curl -fsS --max-time 3 -H "Host: localhost:$CONFIG_PORT" \
            "http://127.0.0.1:$CONFIG_PORT/api/info" 2>/dev/null) || answer=''
        case $answer in
            *"\"version\":\"$1"*) return 0 ;;
        esac
        if systemctl is-failed --quiet "$UNIT"; then return 1; fi
        sleep 0.5
        tries=$((tries + 1))
    done
    return 1
}

# ---------------------------------------------------------------- first installation

install_program() {
    DATA=${OPT_DATA:-/var/lib/$SHORT}
    choose=no
    # Data that is there already comes with its own selection.
    if [ -n "$ALL_APPS" ] && ! has_old_data; then
        choose=yes
        STEPS=4
        APPS=$(printf '%s' "$ALL_APPS" | tr ' ' ,)
    fi
    if [ -n "$OPT_APPS" ]; then APPS=$OPT_APPS; fi
    step_title 'System prüfen'
    row ok Betriebssystem "$SYSTEM"
    row ok Dienste 'systemd gefunden'
    check_space
    row ok Speicher "$(human "$FREE") frei"
    read_config
    PORT=${OPT_PORT:-${CONFIG_PORT:-$DEFAULT_PORT}}
    valid_port "$PORT" || fail "$PORT ist kein gültiger Port." 'Möglich sind 1024 bis 65535.'
    if port_busy "$PORT"; then
        owner=$(port_owner "$PORT")
        row belegt "Port $PORT" "${owner:-wird schon benutzt}"
        if [ "$YES" = yes ] && [ -n "$OPT_PORT" ]; then
            fail "Port $PORT ist belegt." 'Gib mit --port einen anderen an.'
        fi
        PORT=$(free_port)
        printf '\nDas andere Programm bleibt, wie es ist. %s nimmt einfach einen anderen Port. %s ist frei.\n' \
            "$NAME" "$PORT"
    else
        row ok "Port $PORT" frei
    fi
    if has_old_data; then
        row ok 'Frühere Version' "Daten gefunden in $DATA"
    else
        row ok 'Frühere Version' 'keine gefunden'
    fi

    DOMAIN=$CONFIG_DOMAIN
    if [ "$DOMAIN_GIVEN" = yes ]; then DOMAIN=$OPT_DOMAIN; fi
    if [ "$YES" = no ] && [ "$DRY" = no ]; then
        press_enter weiter
        if [ "$choose" = yes ]; then
            step_title 'Welche Apps möchtest du installieren?'
            ask_apps
        fi
        step_title "Wo soll $NAME laufen?"
        ask_place
    else
        STEP_NUMBER=$((STEPS - 1))
    fi
    valid_data "$DATA" || fail "$PROBLEM"
    valid_domain "$DOMAIN" || fail 'Die Adresse ist ungültig.' 'Erwartet wird ein Name wie notes.example.'
    if id "$SHORT" >/dev/null 2>&1 && [ "$(id -u "$SHORT")" -ge 1000 ]; then
        fail "Auf diesem Server gibt es schon einen Benutzer $SHORT." \
            "Der Dienst braucht diesen Namen für sich allein."
    fi

    step_title 'Das wird installiert'
    fact Programm "$BIN"
    if [ -n "$APPS" ]; then fact Apps "$(app_names "$APPS")"; fi
    if has_old_data; then fact Daten "$DATA, vorhandene werden übernommen"; else fact Daten "$DATA"; fi
    fact Dienst "$UNIT, startet mit dem Server"
    fact Benutzer "$SHORT, ohne Anmeldung und ohne Rootrechte"
    if [ -n "$DOMAIN" ]; then
        fact 'Erreichbar unter' "127.0.0.1:$PORT, nach außen über deinen Reverse Proxy"
        fact Adresse "https://$DOMAIN"
    else
        fact 'Erreichbar unter' "http://localhost:$PORT, nur auf diesem Rechner"
    fi
    if [ "$DRY" = yes ]; then
        printf '\nNur angezeigt. An deinem Server wurde nichts geändert.\n'
        return 0
    fi
    if [ "$YES" = no ] && ! confirm 'Jetzt installieren?' installieren; then
        say 'Abgebrochen. An deinem Server wurde nichts geändert.'
        return 0
    fi

    title 'Installation läuft'
    need_manifest
    download
    CHANGING=install
    set_up
    CHANGING=no
    drop_state
    finished
}

ask_place() {
    while :; do
        ask Datenordner "$DATA"
        if valid_data "$ANSWER"; then break; fi
        say "$PROBLEM"
    done
    if [ "$ANSWER" != "$DATA" ]; then
        DATA=$ANSWER
        check_space
        read_config
    fi
    while :; do
        ask Port "$PORT"
        if ! valid_port "$ANSWER"; then
            say 'Möglich sind 1024 bis 65535.'
        elif port_busy "$ANSWER"; then
            say "Port $ANSWER ist belegt."
        else
            break
        fi
    done
    PORT=$ANSWER
    note "Ohne HTTPS kann der Browser nicht verschlüsseln. Leer lassen, wenn du $NAME nur auf diesem Rechner unter localhost nutzt."
    while :; do
        ask Adresse "$DOMAIN"
        if valid_domain "$ANSWER"; then break; fi
        say 'Erwartet wird ein Name wie notes.example, ohne https:// davor.'
    done
    DOMAIN=$ANSWER
}

set_up() {
    begin "Benutzer $SHORT anlegen"
    if ! id "$SHORT" >/dev/null 2>&1; then
        # Marked first: if this is interrupted, removing a user that does not exist does no harm.
        MADE_USER=yes
        add_user || fail 'Der Benutzer ließ sich nicht anlegen.'
    fi
    done_step

    begin 'Datenordner anlegen'
    MADE_BIN=yes
    place_program || fail 'Das Programm startet auf diesem System nicht.'
    if has_old_data; then
        save_state || fail 'Die vorhandenen Daten ließen sich nicht sichern.'
    elif [ ! -d "$DATA" ]; then
        # The topmost folder that is missing, so that undoing leaves no empty parents behind.
        NEW_FOLDER=$DATA
        while [ ! -d "$(dirname -- "$NEW_FOLDER")" ]; do NEW_FOLDER=$(dirname -- "$NEW_FOLDER"); done
        MADE_DATA=yes
        mkdir -p -- "$DATA" || fail 'Der Datenordner ließ sich nicht anlegen.'
    else
        FILLED_DATA=yes
    fi
    if ! { chown -R "$SHORT:$SHORT" "$DATA" && chmod 700 "$DATA"; }; then
        fail 'Der Datenordner ließ sich nicht anlegen.'
    fi
    as_service init --data "$DATA" --port "$PORT" --domain "$DOMAIN" ${APPS:+--apps "$APPS"} ||
        fail 'Der Datenordner ließ sich nicht einrichten.'
    done_step

    begin 'Dienst einrichten'
    MADE_DEFAULTS=yes
    write_defaults || fail 'Die Einstellungen ließen sich nicht speichern.'
    MADE_UNIT=yes
    if ! { write_unit && systemctl daemon-reload && systemctl enable "$UNIT" >/dev/null 2>&1; }; then
        fail 'Der Dienst ließ sich nicht einrichten.'
    fi
    done_step

    begin 'Starten und Antwort abwarten'
    systemctl start "$UNIT" >/dev/null 2>&1 || service_log
    wait_for_answer "$AVAILABLE" || service_log
    done_step
}

service_log() {
    close_step
    journalctl -u "$UNIT" -n 10 --no-pager -o cat >&2 2>/dev/null
    fail "$NAME antwortet nicht."
}

finished() {
    title "Fertig. $NAME läuft."
    if [ -n "$DOMAIN" ]; then url="https://$DOMAIN"; else url="http://localhost:$PORT"; fi
    if code=$("$BIN" code --data "$DATA" 2>/dev/null); then
        note 'Weiter im Browser'
        printf '%s%s/einrichtung%s\n\n' "$RUST" "$url" "$RESET"
        note Einrichtungscode
        printf '\n    %s%s%s\n\n' "$BOLD$LIGHT" "$(printf '%s' "$code" | sed 's/./& /g; s/ $//')" "$RESET"
        note "Gilt einmal und 30 Minuten lang. Leerzeichen kannst du weglassen. Neuer Code: sudo $SHORT code"
    else
        note 'Weiter im Browser, mit deinem bisherigen Konto'
        printf '%s%s%s\n' "$RUST" "$url" "$RESET"
    fi
    if [ -n "$DOMAIN" ]; then
        printf '\nEintrag für deinen Reverse Proxy, hier für Caddy:\n\n%s%s {\n    reverse_proxy 127.0.0.1:%s\n}%s\n' \
            "$DIM" "$DOMAIN" "$PORT" "$RESET"
    fi
    printf '\n'
    commands
}

commands() {
    printf '%s %s\n' "$(pad "sudo $SHORT status" 20)" 'Läuft alles?'
    printf '%s %s\n' "$(pad "sudo $SHORT update" 20)" Aktualisieren
    printf '%s %s\n' "$(pad "sudo $SHORT backup" 20)" 'Jetzt sichern'
    printf '%s %s\n' "$(pad "sudo $SHORT uninstall" 20)" Entfernen
}

# ---------------------------------------------------------------- existing installation

read_installation() {
    INSTALLED=''
    [ -f "$DEFAULTS" ] || [ -f "$UNIT_FILE" ] || [ -f "$BIN" ] || return 1
    DATA=$(sed -n 's/^SR_DATA=//p' "$DEFAULTS" 2>/dev/null)
    DATA=${DATA:-/var/lib/$SHORT}
    INSTALLED=$("$BIN" --version 2>/dev/null | awk '{ print $NF }')
    read_config
    PORT=${CONFIG_PORT:-$DEFAULT_PORT}
    DOMAIN=$CONFIG_DOMAIN
}

existing_program() {
    title "$NAME ist hier schon installiert"
    if systemctl is-active --quiet "$UNIT"; then state='läuft'; else state='läuft nicht'; fi
    fact Installiert "${INSTALLED:-beschädigt}, $state"
    fetch_manifest || AVAILABLE=''
    fact Verfügbar "${AVAILABLE:-nicht abrufbar}"
    read_apps
    if [ -n "$APPS" ]; then fact Apps "$(app_names "$APPS")"; fi
    fact Daten "$DATA, $(human "$(data_size)")"
    if [ "$DRY" = yes ]; then
        printf '\nNur angezeigt. An deinem Server wurde nichts geändert.\n'
        return 0
    fi
    if [ -n "$OPT_APPS" ] && [ -n "$APPS" ]; then
        change_apps
        if [ -z "$OPT_PORT" ] && [ "$DOMAIN_GIVEN" = no ]; then return 0; fi
    fi
    if [ "$YES" = yes ]; then
        if [ -z "$INSTALLED" ] || [ -n "$OPT_PORT" ] || [ "$DOMAIN_GIVEN" = yes ]; then
            replace_program repair
        else
            replace_program update
        fi
        return 0
    fi
    printf '\n'
    choice 1 Aktualisieren 'Sichert vorher. Daten und Einstellungen bleiben.'
    next=2
    if [ -n "$APPS" ]; then
        choice 2 'Apps ändern' 'Apps hinzufügen oder ausschalten'
        next=3
    fi
    choice "$next" Reparieren 'Programm und Dienst neu einrichten'
    choice "$((next + 1))" Entfernen 'Fragt nach, ob die Daten bleiben sollen'
    while :; do
        printf '\n%sNummer tippen, oder Enter für Aktualisieren.%s ' "$DIM" "$RESET"
        read_answer
        case $ANSWER in
            '' | 1) replace_program update; return 0 ;;
            "$next") replace_program repair; return 0 ;;
            "$((next + 1))") remove_program; return 0 ;;
            2) change_apps; return 0 ;;
        esac
    done
}

replace_program() {
    mode=$1
    if [ -z "$AVAILABLE" ]; then need_manifest; fi
    if [ "$mode" = update ] && [ "$AVAILABLE" = "$INSTALLED" ]; then
        printf '\n%s %s ist die neueste Version.\n' "$NAME" "$INSTALLED"
        return 0
    fi
    has_old_data || fail "In $DATA liegen keine Daten von $NAME." \
        'Ist die Festplatte eingehängt? Es wurde nichts geändert.'
    check_space
    PORT=${OPT_PORT:-$PORT}
    if [ "$DOMAIN_GIVEN" = yes ]; then DOMAIN=$OPT_DOMAIN; fi
    valid_port "$PORT" || fail "$PORT ist kein gültiger Port." 'Möglich sind 1024 bis 65535.'
    valid_domain "$DOMAIN" || fail 'Die Adresse ist ungültig.' 'Erwartet wird ein Name wie notes.example.'
    if [ "$PORT" != "$CONFIG_PORT" ] && port_busy "$PORT"; then fail "Port $PORT ist belegt."; fi

    if [ "$mode" = update ]; then title 'Aktualisierung läuft'; else title 'Reparatur läuft'; fi
    begin 'Sicherung anlegen'
    if "$BIN" backup --data "$DATA" >"$WORK/backup.log" 2>&1; then
        done_step
    elif [ "$mode" = repair ]; then
        done_step 'Sicherung übersprungen, das Programm startet nicht'
    else
        close_step
        cat "$WORK/backup.log" >&2
        fail 'Die Sicherung ist fehlgeschlagen.' 'Ohne Sicherung wird nicht aktualisiert. Es wurde nichts geändert.'
    fi
    download

    if [ -f "$UNIT_FILE" ]; then cp -p -- "$UNIT_FILE" "$WORK/unit.old" || fail 'Es ist kein Speicher mehr frei.'; fi
    CHANGING=update
    begin 'Dienst anhalten'
    systemctl stop "$UNIT" >/dev/null 2>&1
    if systemctl is-active --quiet "$UNIT"; then fail 'Der Dienst lässt sich nicht anhalten.'; fi
    save_state || fail 'Der bisherige Stand ließ sich nicht sichern.'
    done_step

    begin 'Programm austauschen'
    if [ -f "$BIN" ]; then
        rm -f -- "$BIN.old"
        ln -- "$BIN" "$BIN.old" || fail 'Das bisherige Programm ließ sich nicht aufheben.'
    fi
    place_program || fail 'Das neue Programm startet auf diesem System nicht.'
    if ! id "$SHORT" >/dev/null 2>&1; then
        add_user || fail 'Der Benutzer ließ sich nicht anlegen.'
    fi
    chown -R "$SHORT:$SHORT" "$DATA" || fail 'Der Datenordner gehört jemand anderem.'
    as_service init --data "$DATA" --port "$PORT" --domain "$DOMAIN" ${OPT_APPS:+--apps "$OPT_APPS"} ||
        fail 'Die Datenbank ließ sich nicht umstellen.'
    if ! { write_defaults && write_unit && systemctl daemon-reload &&
        systemctl enable "$UNIT" >/dev/null 2>&1; }; then
        fail 'Der Dienst ließ sich nicht einrichten.'
    fi
    done_step

    begin 'Starten und Antwort abwarten'
    systemctl reset-failed "$UNIT" >/dev/null 2>&1
    systemctl start "$UNIT" >/dev/null 2>&1 || service_log
    wait_for_answer "$AVAILABLE" || service_log
    done_step
    CHANGING=no
    rm -f -- "$BIN.old"
    drop_state
    title "Fertig. $NAME $AVAILABLE läuft."
}

# ---------------------------------------------------------------- removal

remove_program() {
    title "$NAME entfernen"
    fact 'Wird entfernt' "Programm, Dienst und Benutzer $SHORT"
    fact 'Bleibt erhalten' "$DATA, $(human "$(data_size)")"
    if [ "$DRY" = yes ]; then
        printf '\nNur angezeigt. An deinem Server wurde nichts geändert.\n'
        return 0
    fi
    wipe=no
    if [ "$YES" = no ]; then
        printf '\n'
        choice 1 'Daten behalten' 'Eine neue Installation findet sie wieder.'
        choice 2 'Alles löschen' 'Auch die Sicherungen in diesem Ordner'
        while :; do
            printf '\n%sNummer tippen, oder Enter für Daten behalten.%s ' "$DIM" "$RESET"
            read_answer
            case $ANSWER in
                '' | 1) break ;;
                2) wipe=yes; break ;;
            esac
        done
        if [ "$wipe" = yes ]; then
            printf '\n%sDas lässt sich nicht rückgängig machen, auch nicht mit einem\nWiederherstellungsschlüssel. Zum Bestätigen löschen eintippen.%s\n\n' "$RUST" "$RESET"
            ask Bestätigung ''
            if [ "$ANSWER" != 'löschen' ]; then
                say 'Das war nicht das Wort. An deinem Server wurde nichts geändert.'
                return 0
            fi
        else
            press_enter entfernen
        fi
    fi
    if [ "$wipe" = yes ]; then
        has_old_data || fail "$DATA sieht nicht nach einem Datenordner von $NAME aus." 'Es wurde nichts geändert.'
    fi

    printf '\n'
    CHANGING=remove
    begin 'Dienst entfernen'
    systemctl disable --now "$UNIT" >/dev/null 2>&1
    if systemctl is-active --quiet "$UNIT"; then fail 'Der Dienst lässt sich nicht anhalten.'; fi
    rm -f -- "$UNIT_FILE"
    rm -rf -- "$UNIT_FILE.d"
    systemctl daemon-reload >/dev/null 2>&1
    systemctl reset-failed "$UNIT" >/dev/null 2>&1
    done_step
    if [ "$wipe" = yes ]; then
        begin 'Daten löschen'
        rm -rf -- "$DATA" || fail "$DATA ließ sich nicht vollständig löschen."
        done_step
    elif [ -d "$DATA" ]; then
        # The number of the removed user could be given to another one later.
        chown -R root:root "$DATA"
        chmod 700 "$DATA"
    fi
    begin 'Programm und Benutzer entfernen'
    if id "$SHORT" >/dev/null 2>&1 && [ "$(id -u "$SHORT")" -lt 1000 ]; then
        remove_user || fail "Der Benutzer $SHORT ließ sich nicht entfernen."
    fi
    rm -f -- "$DEFAULTS" "$BIN" "$BIN.old" "$BIN.new"
    done_step
    CHANGING=no
    if [ "$wipe" = yes ]; then
        title "$NAME und alle Daten sind entfernt."
        note 'Sicherungen in anderen Ordnern sind noch da.'
    else
        title "$NAME ist entfernt. Deine Daten liegen in $DATA."
    fi
}

# ---------------------------------------------------------------- options

usage() {
    say "Secure Rust $NAME installieren, aktualisieren oder entfernen."
    title Optionen
    if [ -n "$ALL_APPS" ]; then
        printf '%s %s\n' "$(pad '--apps LISTE' 20)" 'z. B. notes,files. Ohne Angabe: alle'
    fi
    printf '%s %s\n' "$(pad '--domain ADRESSE' 20)" "Adresse, unter der $NAME erreichbar ist"
    printf '%s %s\n' "$(pad '--port ZAHL' 20)" "Standard: $DEFAULT_PORT"
    printf '%s %s\n' "$(pad '--data ORDNER' 20)" "Standard: /var/lib/$SHORT"
    printf '%s %s\n' "$(pad --yes 20)" 'Nicht nachfragen, für Skripte'
    printf '%s %s\n' "$(pad --dry-run 20)" 'Nur anzeigen, nichts verändern'
    printf '%s %s\n' "$(pad --uninstall 20)" 'Entfernen, die Daten bleiben'
    printf '%s %s\n' "$(pad --help 20)" 'Diese Hilfe'
    title 'Ohne Rückfragen installieren'
    say "curl -fsSL $SCRIPT_URL | sudo sh -s -- --yes --domain @EXAMPLE@${ALL_APPS:+ --apps notes,files}"
    title 'Skript vorher ansehen'
    say "curl -fsSLO $SCRIPT_URL"
    say 'less install.sh'
    say 'sudo sh install.sh'
}

value_of() {
    if [ $# -lt 2 ] || [ -z "$2" ]; then fail "Nach $1 fehlt eine Angabe."; fi
}

main() {
    umask 022
    setup_output
    YES=no DRY=no ACTION=auto DOMAIN_GIVEN=no
    OPT_PORT='' OPT_DATA='' OPT_DOMAIN='' OPT_APPS=''
    APPS='' STEPS=3 STEP_NUMBER=0
    CONFIG_PORT='' CONFIG_DOMAIN='' INSTALLED='' AVAILABLE=''
    CHANGING=no SAVED=no WORK=''
    MADE_USER=no MADE_DATA=no FILLED_DATA=no NEW_FOLDER='' MADE_BIN=no MADE_DEFAULTS=no MADE_UNIT=no

    while [ $# -gt 0 ]; do
        case $1 in
            --domain)
                [ $# -ge 2 ] || fail 'Nach --domain fehlt eine Angabe.'
                OPT_DOMAIN=$2 DOMAIN_GIVEN=yes
                shift
                ;;
            --apps)
                [ -n "$ALL_APPS" ] || fail "Die Option $1 gibt es nicht." 'Alle Optionen zeigt --help.'
                value_of "$@"
                sort_apps "$2" || fail "Diese Auswahl gibt es nicht: $2" \
                    "Möglich sind, mit Komma getrennt: $ALL_APPS"
                OPT_APPS=$SORTED
                shift
                ;;
            --port)
                value_of "$@"
                OPT_PORT=$2
                shift
                ;;
            --data)
                value_of "$@"
                OPT_DATA=$2
                shift
                ;;
            --yes) YES=yes ;;
            --dry-run) DRY=yes ;;
            --uninstall) ACTION=uninstall ;;
            # Used by the command of the program itself.
            --update) ACTION=update ;;
            --help | -h)
                usage
                return 0
                ;;
            *) fail "Die Option $1 gibt es nicht." 'Alle Optionen zeigt --help.' ;;
        esac
        shift
    done

    if [ "$(id -u)" -ne 0 ] && [ "$DRY" = no ]; then
        fail 'Dafür sind Rootrechte nötig.' 'Starte das Skript mit sudo.'
    fi
    trap cleanup EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    trap 'exit 129' HUP
    WORK=$(mktemp -d) || fail 'Es ließ sich kein Arbeitsordner anlegen.'

    banner
    check_system
    if [ "$DRY" = no ] && [ "$ACTION" != update ]; then open_terminal; fi
    if read_installation; then
        case $ACTION in
            uninstall) remove_program ;;
            update) replace_program update ;;
            *)
                if [ -n "$OPT_DATA" ] && [ "$OPT_DATA" != "$DATA" ]; then
                    fail "$NAME ist schon installiert, die Daten liegen in $DATA." \
                        'Der Datenordner lässt sich nachträglich nicht ändern.'
                fi
                existing_program
                ;;
        esac
        return 0
    fi
    if [ "$ACTION" != auto ]; then fail "$NAME ist hier nicht installiert."; fi
    note "Installer $VERSION. Bis zu deiner Bestätigung wird nichts verändert."
    install_program
}

main "$@"
