#!/bin/sh
# Lints the chart and renders it with the default values and with each file
# in charts/kevin/ci/, so a broken template fails here and not at install.
set -e
cd "$(dirname "$0")/.."

chart_directory="charts/kevin"

echo "Default values"
helm lint "$chart_directory"
helm template kevin "$chart_directory" > /dev/null

for values_file in "$chart_directory"/ci/*-values.yaml; do
    echo "Values from $values_file"
    helm lint "$chart_directory" --values "$values_file"
    helm template kevin "$chart_directory" --values "$values_file" > /dev/null
done
echo "The chart renders with every values file."

node tests/test_pictures.js
node tests/test_chats.js
node tests/test_render_config.js
