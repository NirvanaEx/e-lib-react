#!/bin/sh
# Run with sh from the repository checkout. Never touch a real backup mount.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
sed -n '/^current=\$1$/,/^PITR_RETENTION$/p' backup-e-lib.sh | sed '$d' > "$tmp/raw"
[ "$(grep -c /backups/pitr "$tmp/raw")" = 2 ]
sed 's|/backups/pitr|$sandbox|g' "$tmp/raw" > "$tmp/retain"
cd "$tmp"
export sandbox="$tmp/pitr"
mkdir -p pitr/base pitr/wal
make_base() {
  mkdir "pitr/base/$1"
  for file in base.tar.gz pg_wal.tar.gz backup_manifest; do
    echo x > "pitr/base/$1/$file"
  done
}
current=20260201T000000Z
old=20250101T000000Z
other=20260131T000000Z
make_base "$old"
make_base "$current"
touch -t 202501010000 "pitr/base/$old"
touch -t 202501010000 pitr/wal/000000010000000000000001 pitr/wal/00000001.history pitr/wal/00000001000000000000000X
touch pitr/wal/000000010000000000000002
ln -s 000000010000000000000002 pitr/wal/000000010000000000000003
run() { sh -eu retain "$current" "$1" "$2"; }
run 7 8
test -d "pitr/base/$old"
make_base "$other"
if run 7 7 || run 0 8 || run invalid 8; then exit 1; fi
mv "pitr/base/$other/backup_manifest" manifest
if run 7 8; then exit 1; fi
test -d "pitr/base/$old"
mv manifest "pitr/base/$other/backup_manifest"
run 7 8
test ! -e "pitr/base/$old"
test -d "pitr/base/$current"
test -d "pitr/base/$other"
test ! -e pitr/wal/000000010000000000000001
test -f pitr/wal/000000010000000000000002
test -L pitr/wal/000000010000000000000003
test -f pitr/wal/00000001.history
test -f pitr/wal/00000001000000000000000X
echo "PITR retention tests passed"
