#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 -U postgres -d crm <<'SQL'
\getenv pass CRM_PASSWORD
CREATE ROLE crm LOGIN PASSWORD :'pass';
ALTER DATABASE crm OWNER TO crm;
SQL
