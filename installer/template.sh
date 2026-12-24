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

# ---------------------------------------------------------------- language

# Sets FORMAT for LANG_CODE and a name. Generated from installer/texts.txt.
@TEXTS@

# t NAME VALUES: prints a text in the chosen language.
t() {
    find_text "$1"
    shift
    # shellcheck disable=SC2059
    printf "$FORMAT" "$@"
}

known_language() {
    case $1 in
        de | en | zh | es) return 0 ;;
    esac
    return 1
}

# What was chosen last time, else the language of the system, else English.
guess_language() {
    LANG_CODE=$(sed -n 's/^SR_LANG=//p' "$DEFAULTS" 2>/dev/null)
    SAVED_LANG=$LANG_CODE
    if known_language "$LANG_CODE"; then
        LANG_KNOWN=yes
        return 0
    fi
    case ${LC_ALL:-${LC_MESSAGES:-${LANG:-}}} in
        de*) LANG_CODE=de ;;
        zh*) LANG_CODE=zh ;;
        es*) LANG_CODE=es ;;
        *) LANG_CODE=en ;;
    esac
}

ask_language() {
    title 'Sprache / Language / 语言 / Idioma'
    choice 1 Deutsch
    choice 2 English
    choice 3 中文
    choice 4 Español
    case $LANG_CODE in
        de) preset=1 ;;
        en) preset=2 ;;
        zh) preset=3 ;;
        es) preset=4 ;;
    esac
    while :; do
        printf '\n1-4 %s[%s]%s: ' "$DIM" "$preset" "$RESET"
        read_answer
        case ${ANSWER:-$preset} in
            1) LANG_CODE=de ;;
            2) LANG_CODE=en ;;
            3) LANG_CODE=zh ;;
            4) LANG_CODE=es ;;
            *) continue ;;
        esac
        break
    done
    printf '\n'
}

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

# Pads by columns. printf counts bytes, which would shift every line with an umlaut. Chinese
# characters take two columns, their first byte is at least 343.
pad() {
    count=$(printf '%s' "$1" | LC_ALL=C tr -d '\200-\277' | wc -c)
    count=$((count + $(printf '%s' "$1" | LC_ALL=C tr -cd '\343-\357' | wc -c)))
    printf '%s' "$1"
    while [ "$count" -lt "$2" ]; do
        printf ' '
        count=$((count + 1))
    done
}

row() {
    case $1 in
        ok) color=$GREEN word=ok ;;
        *) color=$RUST word=$(t busy) ;;
    esac
    printf '%s%s%s %s %s%s%s\n' "$color" "$(pad "$word" 7)" "$RESET" "$(pad "$2" 18)" "$DIM" "$3" "$RESET"
}

fact() { printf '%s%s%s %s\n' "$DIM" "$(pad "$1" 18)" "$RESET" "$2"; }
choice() { printf '%s%s%s   %s %s%s%s\n' "$RUST" "$1" "$RESET" "$(pad "$2" 16)" "$DIM" "${3:-}" "$RESET"; }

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
    printf '%s%s%s %s\n' "$RUST" "$(pad "$(t error)" 7)" "$RESET" "$1" >&2
    shift
    if [ $# -gt 0 ]; then printf '\n%s\n' "$*" >&2; fi
    exit 1
}

# ---------------------------------------------------------------- input

# The standard input is the script itself, so answers come from the terminal.
open_terminal() {
    [ "$YES" = no ] || return 0
    if ! (: </dev/tty) 2>/dev/null; then
        fail "$(t no_terminal)" \
            "$(t no_terminal_hint "$SCRIPT_URL")"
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
    printf '\n%sEnter%s %s   %s%s%s %s ' "$RUST" "$RESET" "$1" "$BOLD" "$(t key_cancel)" "$RESET" "$(t cancel)"
    read_answer
}

confirm() {
    while :; do
        printf '\n%s %s%s%s %s   %sN%s %s: ' "$1" "$RUST" "$(t yes_key)" "$RESET" "$2" "$BOLD" "$RESET" "$(t cancel)"
        read_answer
        [ -n "$ANSWER" ] || continue
        ANSWER=$(printf '%s' "$ANSWER" | tr '[:upper:]' '[:lower:]')
        case " $(t yes_words) " in *" $ANSWER "*) return 0 ;; esac
        case " $(t no_words) " in *" $ANSWER "*) return 1 ;; esac
    done
}

# ---------------------------------------------------------------- leaving

# Closing the terminal sends two signals shortly after one another. Without this the second one would
# end the cleanup before it has begun.
stopped() {
    if [ "$CLEANING" = no ]; then
        CLEANING=yes
        exit "$1"
    fi
}

cleanup() {
    code=$? CLEANING=yes
    trap '' INT TERM HUP
    trap - EXIT
    close_step
    if [ "$code" -ne 0 ]; then
        case $CHANGING in
            install) undo_install ;;
            update) undo_update ;;
            remove) say "$(t remove_interrupted)" >&2 ;;
            *) if [ "$code" -eq 130 ]; then
                printf '\n%s\n' "$(t aborted)" >&2
            fi ;;
        esac
    fi
    [ -z "$WORK" ] || rm -rf -- "$WORK"
    exit "$code"
}

undo_install() {
    printf '\n%s\n' "$(t undoing)" >&2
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
    say "$(t undone)" >&2
}

undo_update() {
    printf '\n%s\n' "$(t restoring)" >&2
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
        say "$(t runs_again "$NAME" "$INSTALLED")" >&2
    else
        say "$(t old_silent "$UNIT")" >&2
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
    [ -r /etc/os-release ] || fail "$(t os_unsupported)" \
        "$(t os_needed)"
    # shellcheck source=/dev/null
    SYSTEM=$(. /etc/os-release && printf '%s %s' "${NAME:-Linux}" "${VERSION_ID:-}")
    SYSTEM=$(printf '%s' "$SYSTEM" | sed 's/ GNU\/Linux//; s/ *$//')
    case $(uname -m) in
        x86_64 | amd64) ARCH=x86_64 ;;
        aarch64 | arm64) ARCH=aarch64 ;;
        *) fail "$(t cpu_unsupported "$(uname -m)")" "$(t cpu_possible)" ;;
    esac
    SYSTEM="$SYSTEM, $ARCH"
    [ -d /run/systemd/system ] || fail "$(t no_systemd)" \
        "$(t systemd_needed "$NAME")"
    for tool in curl openssl sha256sum runuser useradd systemctl awk; do
        command -v "$tool" >/dev/null 2>&1 || fail "$(t tool_missing "$tool")" \
            "$(t tool_install "$(package_of "$tool")")"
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
    awk -v kb="$1" -v mark="$(t decimal)" 'BEGIN {
        size = kb * 1024
        if (size >= 1e11) printf "%.0f GB", size / 1e9
        else if (size >= 1e9) { text = sprintf("%.1f GB", size / 1e9); sub(/[.,]/, mark, text); printf "%s", text }
        else if (size >= 1e6) printf "%.0f MB", size / 1e6
        else printf "%.0f KB", size / 1e3
    }'
}

check_space() {
    FREE=$(free_kb "$DATA")
    [ "$FREE" -ge 300000 ] || fail "$(t space_low "$(human "$FREE")")" \
        "$(t space_needed)"
}

data_size() { du -sk -- "$DATA" 2>/dev/null | awk '{ print $1 }'; }

port_busy() {
    cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | awk -v port="$(printf ':%04X' "$1")" '
        $4 == "0A" && substr($2, length($2) - 4) == port { found = 1 }
        END { exit !found }'
}

port_owner() {
    command -v ss >/dev/null 2>&1 || return 0
    owner=$(ss -ltnpH "sport = :$1" 2>/dev/null |
        sed -n 's/.*users:(("\([^"]*\)",pid=\([0-9]*\).*/\1 \2/p' | head -n 1)
    if [ -n "$owner" ]; then t port_used_by "${owner% *}" "${owner##* }"; fi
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
        *) PROBLEM="$(t path_absolute)" ;;
    esac
    case $1 in
        *[!A-Za-z0-9/._-]*) PROBLEM="$(t path_characters)" ;;
        */../* | */.. | */./* | *//* | */) PROBLEM="$(t path_simple)" ;;
        /home | /home/* | /root | /root/* | /tmp | /tmp/* | /var/tmp | /var/tmp/* | /run | /run/* | /dev/* | /proc/* | /sys/*)
            PROBLEM="$(t path_protected)" ;;
    esac
    if [ -z "$PROBLEM" ] && [ -e "$1" ] && [ ! -e "$1/config.toml" ]; then
        if [ ! -d "$1" ] || [ -n "$(ls -A -- "$1")" ]; then
            PROBLEM="$(t path_taken "$1")"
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

app_about() { t "about_$1"; }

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
        note "$(t apps_toggle)"
        press_enter "$(t next)"
        printf '\n'
        if [ -z "$ANSWER" ]; then
            if [ -n "$APPS" ]; then break; fi
            say "$(t apps_minimum)"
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
        title "$(t apps_which_use)"
        ask_apps
    fi
    if [ "$APPS" = "$before" ]; then
        say "$(t apps_unchanged)"
        return 0
    fi
    # The service reads its settings for every request, so it can keep running.
    as_service init --data "$DATA" --apps "$APPS" || fail "$(t apps_not_saved)"
    if systemctl is-active --quiet "$UNIT"; then
        title "$(t ready "$NAME")"
    else
        title "$(t apps_stopped "$NAME")"
    fi
    fact "$(t version)" "$INSTALLED"
    fact "$(t apps)" "$(app_names "$APPS")"
    if [ -n "$DOMAIN" ]; then fact "$(t address)" "https://$DOMAIN"; else fact "$(t address)" "http://localhost:$PORT"; fi
    fact "$(t data)" "$(t unchanged)"
    printf '\n'
    note "$(t apps_kept)"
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
    [ -n "$RELEASE_KEY" ] || fail "$(t no_key)" \
        "$(t load_again "$SCRIPT_URL")"
    base=${SR_BASE_URL:-https://github.com/$REPOSITORY/releases/latest/download}
    fetch "$base" SHA256SUMS || return 1
    fetch "$base" SHA256SUMS.sig || return 1
    printf '%s\n' "$RELEASE_KEY" >"$WORK/release.pub"
    if ! openssl pkeyutl -verify -pubin -inkey "$WORK/release.pub" -rawin \
        -in "$WORK/SHA256SUMS" -sigfile "$WORK/SHA256SUMS.sig" >/dev/null 2>&1; then
        rm -f -- "$WORK/SHA256SUMS"
        close_step
        printf '%s%s%s %s\n' "$RUST" "$(pad "$(t error)" 7)" "$RESET" "$(t signature_wrong)" >&2
        damaged
    fi
    AVAILABLE=$(awk -v short="$SHORT" -v arch="$ARCH" '
        $2 ~ "^" short "-[0-9]+[.][0-9]+[.][0-9]+-" arch "$" {
            split($2, part, "-"); print part[2]; exit
        }' "$WORK/SHA256SUMS")
    [ -n "$AVAILABLE" ] || fail "$(t no_program "$ARCH")"
    # A signature stays valid forever, so an old release could be passed off as the current one.
    for known in "$VERSION" ${INSTALLED:+"$INSTALLED"}; do
        if older "$AVAILABLE" "$known"; then
            fail "$(t too_old "$AVAILABLE" "$known")" \
                "$(t no_older)"
        fi
    done
    FILE="$SHORT-$AVAILABLE-$ARCH"
}

older() {
    [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -n 1)" = "$1" ]
}

damaged() {
    {
        printf '\n%s\n%s\n' "$(t damaged)" "$(t server_unchanged)"
        if [ $# -gt 0 ]; then
            printf '\n'
            fact "$(t sum_wanted)" "$(short_sum "$1")"
            fact "$(t sum_actual)" "$(short_sum "$2")"
        fi
        printf '\n%s\n' "$(t report)"
    } >&2
    exit 1
}

short_sum() { printf '%s' "$1" | cut -c 1-16 | sed 's/..../& /g; s/ $//'; }

download() {
    begin "$(t download "$SHORT" "$AVAILABLE")"
    base=${SR_BASE_URL:-https://github.com/$REPOSITORY/releases/download/v$AVAILABLE}
    fetch "$base" "$FILE" || fail "$(t download_failed)" \
        "$(t check_connection)"
    done_step "$(t download "$SHORT" "$AVAILABLE"), $(human "$(($(wc -c <"$WORK/$FILE") / 1024))")"
    begin "$(t check_signature)"
    wanted=$(awk -v file="$FILE" '$2 == file { print $1; exit }' "$WORK/SHA256SUMS")
    actual=$(sha256sum "$WORK/$FILE" | awk '{ print $1 }')
    if [ "$wanted" != "$actual" ]; then
        rm -f -- "$WORK/$FILE"
        close_step
        printf '%s%s%s %s\n' "$RUST" "$(pad "$(t error)" 7)" "$RESET" "$(t signature_wrong)" >&2
        damaged "$wanted" "$actual"
    fi
    done_step
}

need_manifest() {
    fetch_manifest || fail "$(t unreachable)" \
        "$(t check_connection)"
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
    printf '# Written by the installer. The command %s reads it to find the data.\nSR_DATA=%s\nSR_LANG=%s\n' \
        "$SHORT" "$DATA" "$LANG_CODE" >"$DEFAULTS"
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
    step_title "$(t check_title)"
    row ok "$(t os)" "$SYSTEM"
    row ok "$(t services)" "$(t systemd_found)"
    check_space
    row ok "$(t space)" "$(t space_free "$(human "$FREE")")"
    read_config
    PORT=${OPT_PORT:-${CONFIG_PORT:-$DEFAULT_PORT}}
    valid_port "$PORT" || fail "$(t port_invalid "$PORT")" "$(t port_range)"
    if port_busy "$PORT"; then
        owner=$(port_owner "$PORT")
        row busy "$(t port_number "$PORT")" "${owner:-$(t port_in_use)}"
        if [ "$YES" = yes ] && [ -n "$OPT_PORT" ]; then
            fail "$(t port_taken "$PORT")" "$(t port_option)"
        fi
        PORT=$(free_port)
        printf '\n%s\n' "$(t port_other "$NAME" "$PORT")"
    else
        row ok "$(t port_number "$PORT")" "$(t free)"
    fi
    if has_old_data; then
        row ok "$(t previous)" "$(t data_found "$DATA")"
    else
        row ok "$(t previous)" "$(t none_found)"
    fi

    DOMAIN=$CONFIG_DOMAIN
    if [ "$DOMAIN_GIVEN" = yes ]; then DOMAIN=$OPT_DOMAIN; fi
    if [ "$YES" = no ] && [ "$DRY" = no ]; then
        press_enter "$(t next)"
        if [ "$choose" = yes ]; then
            step_title "$(t apps_which_install)"
            ask_apps
        fi
        step_title "$(t where "$NAME")"
        ask_place
    else
        STEP_NUMBER=$((STEPS - 1))
    fi
    valid_data "$DATA" || fail "$PROBLEM"
    valid_domain "$DOMAIN" || fail "$(t domain_invalid)" "$(t domain_example)"
    if id "$SHORT" >/dev/null 2>&1 && [ "$(id -u "$SHORT")" -ge 1000 ]; then
        fail "$(t user_exists "$SHORT")" \
            "$(t user_alone)"
    fi

    step_title "$(t summary)"
    fact "$(t program)" "$BIN"
    if [ -n "$APPS" ]; then fact "$(t apps)" "$(app_names "$APPS")"; fi
    if has_old_data; then fact "$(t data)" "$(t data_reused "$DATA")"; else fact "$(t data)" "$DATA"; fi
    fact "$(t service)" "$(t service_starts "$UNIT")"
    fact "$(t user)" "$(t user_plain "$SHORT")"
    if [ -n "$DOMAIN" ]; then
        fact "$(t reachable)" "$(t reach_proxy "$PORT")"
        fact "$(t address)" "https://$DOMAIN"
    else
        fact "$(t reachable)" "$(t reach_local "$PORT")"
    fi
    if [ "$DRY" = yes ]; then
        printf '\n%s\n' "$(t dry_run)"
        return 0
    fi
    if [ "$YES" = no ] && ! confirm "$(t install_now)" "$(t install)"; then
        say "$(t aborted)"
        return 0
    fi

    title "$(t installing)"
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
        ask "$(t data_folder)" "$DATA"
        if valid_data "$ANSWER"; then break; fi
        say "$PROBLEM"
    done
    if [ "$ANSWER" != "$DATA" ]; then
        DATA=$ANSWER
        check_space
        read_config
    fi
    while :; do
        ask "$(t port)" "$PORT"
        if ! valid_port "$ANSWER"; then
            say "$(t port_range)"
        elif port_busy "$ANSWER"; then
            say "$(t port_taken "$ANSWER")"
        else
            break
        fi
    done
    PORT=$ANSWER
    note "$(t https_note "$NAME")"
    while :; do
        ask "$(t address)" "$DOMAIN"
        if valid_domain "$ANSWER"; then break; fi
        say "$(t domain_format)"
    done
    DOMAIN=$ANSWER
}

set_up() {
    begin "$(t add_user "$SHORT")"
    if ! id "$SHORT" >/dev/null 2>&1; then
        # Marked first: if this is interrupted, removing a user that does not exist does no harm.
        MADE_USER=yes
        add_user || fail "$(t add_user_failed)"
    fi
    done_step

    begin "$(t add_data)"
    MADE_BIN=yes
    place_program || fail "$(t program_fails)"
    if has_old_data; then
        save_state || fail "$(t data_not_saved)"
    elif [ ! -d "$DATA" ]; then
        # The topmost folder that is missing, so that undoing leaves no empty parents behind.
        NEW_FOLDER=$DATA
        while [ ! -d "$(dirname -- "$NEW_FOLDER")" ]; do NEW_FOLDER=$(dirname -- "$NEW_FOLDER"); done
        MADE_DATA=yes
        mkdir -p -- "$DATA" || fail "$(t add_data_failed)"
    else
        FILLED_DATA=yes
    fi
    if ! { chown -R "$SHORT:$SHORT" "$DATA" && chmod 700 "$DATA"; }; then
        fail "$(t add_data_failed)"
    fi
    as_service init --data "$DATA" --port "$PORT" --domain "$DOMAIN" ${APPS:+--apps "$APPS"} ||
        fail "$(t init_failed)"
    done_step

    begin "$(t add_service)"
    MADE_DEFAULTS=yes
    write_defaults || fail "$(t settings_failed)"
    MADE_UNIT=yes
    if ! { write_unit && systemctl daemon-reload && systemctl enable "$UNIT" >/dev/null 2>&1; }; then
        fail "$(t add_service_failed)"
    fi
    done_step

    begin "$(t start)"
    systemctl start "$UNIT" >/dev/null 2>&1 || service_log
    wait_for_answer "$AVAILABLE" || service_log
    done_step
}

service_log() {
    close_step
    journalctl -u "$UNIT" -n 10 --no-pager -o cat >&2 2>/dev/null
    fail "$(t no_answer "$NAME")"
}

finished() {
    title "$(t ready "$NAME")"
    if [ -n "$DOMAIN" ]; then url="https://$DOMAIN"; else url="http://localhost:$PORT"; fi
    if code=$("$BIN" code --data "$DATA" 2>/dev/null); then
        note "$(t browser)"
        printf '%s%s/einrichtung%s\n\n' "$RUST" "$url" "$RESET"
        note "$(t code)"
        printf '\n    %s%s%s\n\n' "$BOLD$LIGHT" "$(printf '%s' "$code" | sed 's/./& /g; s/ $//')" "$RESET"
        note "$(t code_note "$SHORT")"
    else
        note "$(t browser_account)"
        printf '%s%s%s\n' "$RUST" "$url" "$RESET"
    fi
    if [ -n "$DOMAIN" ]; then
        printf '\n%s\n\n%s%s {\n    reverse_proxy 127.0.0.1:%s\n}%s\n' "$(t caddy)" \
            "$DIM" "$DOMAIN" "$PORT" "$RESET"
    fi
    printf '\n'
    commands
}

commands() {
    printf '%s %s\n' "$(pad "sudo $SHORT status" 20)" "$(t command_status)"
    printf '%s %s\n' "$(pad "sudo $SHORT update" 20)" "$(t update)"
    printf '%s %s\n' "$(pad "sudo $SHORT backup" 20)" "$(t command_backup)"
    printf '%s %s\n' "$(pad "sudo $SHORT uninstall" 20)" "$(t remove)"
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
    title "$(t existing "$NAME")"
    if systemctl is-active --quiet "$UNIT"; then state=$(t runs); else state=$(t stopped); fi
    fact "$(t installed)" "${INSTALLED:-$(t broken)}, $state"
    fetch_manifest || AVAILABLE=''
    fact "$(t available)" "${AVAILABLE:-$(t not_available)}"
    read_apps
    if [ -n "$APPS" ]; then fact "$(t apps)" "$(app_names "$APPS")"; fi
    fact "$(t data)" "$DATA, $(human "$(data_size)")"
    if [ "$DRY" = yes ]; then
        printf '\n%s\n' "$(t dry_run)"
        return 0
    fi
    # A damaged installation gets its language when it is repaired.
    if [ "$LANG_CODE" != "$SAVED_LANG" ] && [ -n "$INSTALLED" ] && [ -f "$DEFAULTS" ] && [ -f "$UNIT_FILE" ]; then
        change_language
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
    choice 1 "$(t update)" "$(t update_about)"
    next=2
    if [ -n "$APPS" ]; then
        choice 2 "$(t apps_change)" "$(t apps_change_about)"
        next=3
    fi
    choice "$next" "$(t repair)" "$(t repair_about)"
    choice "$((next + 1))" "$(t remove)" "$(t remove_about)"
    choice "$((next + 2))" "$(t lang_change)" "$(t lang_change_about)"
    while :; do
        printf '\n%s%s%s ' "$DIM" "$(t choose_update)" "$RESET"
        read_answer
        case $ANSWER in
            '' | 1) replace_program update; return 0 ;;
            "$next") replace_program repair; return 0 ;;
            "$((next + 1))") remove_program; return 0 ;;
            "$((next + 2))") ask_language; change_language; return 0 ;;
            2) change_apps; return 0 ;;
        esac
    done
}

# The service reads its language only when it starts.
change_language() {
    write_defaults || fail "$(t settings_failed)"
    if systemctl is-active --quiet "$UNIT"; then
        systemctl restart "$UNIT" >/dev/null 2>&1 || service_log
        wait_for_answer "$INSTALLED" || service_log
    fi
    printf '\n%s\n' "$(t lang_changed "$NAME")"
}

replace_program() {
    mode=$1
    if [ -z "$AVAILABLE" ]; then need_manifest; fi
    if [ "$mode" = update ] && [ "$AVAILABLE" = "$INSTALLED" ]; then
        printf '\n%s\n' "$(t newest "$NAME" "$INSTALLED")"
        return 0
    fi
    has_old_data || fail "$(t no_data "$DATA" "$NAME")" \
        "$(t disk_mounted)"
    check_space
    PORT=${OPT_PORT:-$PORT}
    if [ "$DOMAIN_GIVEN" = yes ]; then DOMAIN=$OPT_DOMAIN; fi
    valid_port "$PORT" || fail "$(t port_invalid "$PORT")" "$(t port_range)"
    valid_domain "$DOMAIN" || fail "$(t domain_invalid)" "$(t domain_example)"
    if [ "$PORT" != "$CONFIG_PORT" ] && port_busy "$PORT"; then fail "$(t port_taken "$PORT")"; fi

    if [ "$mode" = update ]; then title "$(t updating)"; else title "$(t repairing)"; fi
    begin "$(t backup)"
    if "$BIN" backup --data "$DATA" >"$WORK/backup.log" 2>&1; then
        done_step
    elif [ "$mode" = repair ]; then
        done_step "$(t backup_skipped)"
    else
        close_step
        cat "$WORK/backup.log" >&2
        fail "$(t backup_failed)" "$(t backup_needed)"
    fi
    download

    if [ -f "$UNIT_FILE" ]; then cp -p -- "$UNIT_FILE" "$WORK/unit.old" || fail "$(t no_space)"; fi
    CHANGING=update
    begin "$(t stop)"
    systemctl stop "$UNIT" >/dev/null 2>&1
    if systemctl is-active --quiet "$UNIT"; then fail "$(t stop_failed)"; fi
    save_state || fail "$(t state_not_saved)"
    done_step

    begin "$(t replace)"
    if [ -f "$BIN" ]; then
        rm -f -- "$BIN.old"
        ln -- "$BIN" "$BIN.old" || fail "$(t old_not_kept)"
    fi
    place_program || fail "$(t new_fails)"
    if ! id "$SHORT" >/dev/null 2>&1; then
        add_user || fail "$(t add_user_failed)"
    fi
    chown -R "$SHORT:$SHORT" "$DATA" || fail "$(t folder_foreign)"
    as_service init --data "$DATA" --port "$PORT" --domain "$DOMAIN" ${OPT_APPS:+--apps "$OPT_APPS"} ||
        fail "$(t database_failed)"
    if ! { write_defaults && write_unit && systemctl daemon-reload &&
        systemctl enable "$UNIT" >/dev/null 2>&1; }; then
        fail "$(t add_service_failed)"
    fi
    done_step

    begin "$(t start)"
    systemctl reset-failed "$UNIT" >/dev/null 2>&1
    systemctl start "$UNIT" >/dev/null 2>&1 || service_log
    wait_for_answer "$AVAILABLE" || service_log
    done_step
    CHANGING=no
    rm -f -- "$BIN.old"
    drop_state
    title "$(t ready "$NAME $AVAILABLE")"
}

# ---------------------------------------------------------------- removal

remove_program() {
    title "$(t remove_title "$NAME")"
    fact "$(t removed_label)" "$(t removed_parts "$SHORT")"
    fact "$(t kept_label)" "$DATA, $(human "$(data_size)")"
    if [ "$DRY" = yes ]; then
        printf '\n%s\n' "$(t dry_run)"
        return 0
    fi
    wipe=no
    if [ "$YES" = no ]; then
        printf '\n'
        choice 1 "$(t keep)" "$(t keep_about)"
        choice 2 "$(t wipe)" "$(t wipe_about)"
        while :; do
            printf '\n%s%s%s ' "$DIM" "$(t choose_keep)" "$RESET"
            read_answer
            case $ANSWER in
                '' | 1) break ;;
                2) wipe=yes; break ;;
            esac
        done
        if [ "$wipe" = yes ]; then
            printf '\n%s%s%s\n\n' "$RUST" "$(t wipe_warning "$(t wipe_word)")" "$RESET"
            ask "$(t confirmation)" ''
            if [ "$ANSWER" != "$(t wipe_word)" ]; then
                say "$(t wrong_word)"
                return 0
            fi
        else
            press_enter "$(t remove | tr "[:upper:]" "[:lower:]")"
        fi
    fi
    if [ "$wipe" = yes ]; then
        has_old_data || fail "$(t not_data "$DATA" "$NAME")" "$(t nothing_changed)"
    fi

    printf '\n'
    CHANGING=remove
    begin "$(t remove_service)"
    systemctl disable --now "$UNIT" >/dev/null 2>&1
    if systemctl is-active --quiet "$UNIT"; then fail "$(t stop_failed)"; fi
    rm -f -- "$UNIT_FILE"
    rm -rf -- "$UNIT_FILE.d"
    systemctl daemon-reload >/dev/null 2>&1
    systemctl reset-failed "$UNIT" >/dev/null 2>&1
    done_step
    if [ "$wipe" = yes ]; then
        begin "$(t wipe_data)"
        rm -rf -- "$DATA" || fail "$(t wipe_failed "$DATA")"
        done_step
    elif [ -d "$DATA" ]; then
        # The number of the removed user could be given to another one later.
        chown -R root:root "$DATA"
        chmod 700 "$DATA"
    fi
    begin "$(t remove_rest)"
    if id "$SHORT" >/dev/null 2>&1 && [ "$(id -u "$SHORT")" -lt 1000 ]; then
        remove_user || fail "$(t remove_user_failed "$SHORT")"
    fi
    rm -f -- "$DEFAULTS" "$BIN" "$BIN.old" "$BIN.new"
    done_step
    CHANGING=no
    if [ "$wipe" = yes ]; then
        title "$(t all_removed "$NAME")"
        note "$(t other_backups)"
    else
        title "$(t removed "$NAME" "$DATA")"
    fi
}

# ---------------------------------------------------------------- options

usage() {
    say "$(t usage "$NAME")"
    title "$(t options)"
    if [ -n "$ALL_APPS" ]; then
        printf '%s %s\n' "$(pad "--apps $(t value_list)" 20)" "$(t option_apps)"
    fi
    printf '%s %s\n' "$(pad "--domain $(t value_address)" 20)" "$(t option_domain "$NAME")"
    printf '%s %s\n' "$(pad "--port $(t value_number)" 20)" "$(t option_default "$DEFAULT_PORT")"
    printf '%s %s\n' "$(pad "--data $(t value_folder)" 20)" "$(t option_default "/var/lib/$SHORT")"
    printf '%s %s\n' "$(pad "--lang $(t value_language)" 20)" "$(t option_lang)"
    printf '%s %s\n' "$(pad --yes 20)" "$(t option_yes)"
    printf '%s %s\n' "$(pad --dry-run 20)" "$(t option_dry_run)"
    printf '%s %s\n' "$(pad --uninstall 20)" "$(t option_uninstall)"
    printf '%s %s\n' "$(pad --help 20)" "$(t option_help)"
    title "$(t usage_unattended)"
    say "curl -fsSL $SCRIPT_URL | sudo sh -s -- --yes --domain @EXAMPLE@${ALL_APPS:+ --apps notes,files}"
    title "$(t usage_inspect)"
    say "curl -fsSLO $SCRIPT_URL"
    say 'less install.sh'
    say 'sudo sh install.sh'
}

value_of() {
    if [ $# -lt 2 ] || [ -z "$2" ]; then fail "$(t missing_value "$1")"; fi
}

main() {
    umask 022
    setup_output
    YES=no DRY=no ACTION=auto DOMAIN_GIVEN=no
    OPT_PORT='' OPT_DATA='' OPT_DOMAIN='' OPT_APPS=''
    APPS='' STEPS=3 STEP_NUMBER=0
    LANG_KNOWN=no
    CONFIG_PORT='' CONFIG_DOMAIN='' INSTALLED='' AVAILABLE=''
    CHANGING=no SAVED=no WORK=''
    MADE_USER=no MADE_DATA=no FILLED_DATA=no NEW_FOLDER='' MADE_BIN=no MADE_DEFAULTS=no MADE_UNIT=no

    guess_language
    # First, so that everything about the other options is already said in this language.
    before=''
    for option in "$@"; do
        if [ "$before" = --lang ] && known_language "$option"; then
            LANG_CODE=$option LANG_KNOWN=yes
        fi
        before=$option
    done
    while [ $# -gt 0 ]; do
        case $1 in
            --lang)
                value_of "$@"
                known_language "$2" || fail "$(t unknown_lang "$2")" "$(t langs_possible)"
                shift
                ;;
            --domain)
                [ $# -ge 2 ] || fail "$(t missing_value "$1")"
                OPT_DOMAIN=$2 DOMAIN_GIVEN=yes
                shift
                ;;
            --apps)
                [ -n "$ALL_APPS" ] || fail "$(t unknown_option "$1")" "$(t see_help)"
                value_of "$@"
                sort_apps "$2" || fail "$(t unknown_apps "$2")" \
                    "$(t apps_possible "$ALL_APPS")"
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
            *) fail "$(t unknown_option "$1")" "$(t see_help)" ;;
        esac
        shift
    done

    if [ "$(id -u)" -ne 0 ] && [ "$DRY" = no ]; then
        fail "$(t root_needed)" "$(t use_sudo)"
    fi
    CLEANING=no
    trap cleanup EXIT
    trap 'stopped 130' INT
    trap 'stopped 143' TERM
    trap 'stopped 129' HUP
    WORK=$(mktemp -d) || fail "$(t no_work)"

    banner
    if [ "$DRY" = no ] && [ "$ACTION" != update ]; then
        open_terminal
        if [ "$YES" = no ] && [ "$LANG_KNOWN" = no ]; then ask_language; fi
    fi
    check_system
    if read_installation; then
        case $ACTION in
            uninstall) remove_program ;;
            update) replace_program update ;;
            *)
                if [ -n "$OPT_DATA" ] && [ "$OPT_DATA" != "$DATA" ]; then
                    fail "$(t already_installed "$NAME" "$DATA")" \
                        "$(t data_fixed)"
                fi
                existing_program
                ;;
        esac
        return 0
    fi
    if [ "$ACTION" != auto ]; then fail "$(t not_installed "$NAME")"; fi
    note "$(t intro "$VERSION")"
    install_program
}

main "$@"
