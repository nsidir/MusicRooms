#!/bin/sh

set -e

if [ ! -d "/usr/src/app/node_modules/drizzle-orm" ]; then
    echo "node_modules not found. Installing dependencies..."
    npm install
fi

exec "$@"