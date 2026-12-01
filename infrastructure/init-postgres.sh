#!/bin/sh
set -eu
for name in identity routing payments traffic mobility prediction notifications audit; do
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
        -v name="uf_$name" -v pwd="uf_${name}_local_only" <<'SQL'
CREATE ROLE :"name" LOGIN PASSWORD :'pwd';
CREATE DATABASE :"name" OWNER :"name";
REVOKE ALL ON DATABASE :"name" FROM PUBLIC;
SQL
done
