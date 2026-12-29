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

# Without a prompt Secret the template adds the date: 3 Kevin prompts and 2 for a locked phone.
dated_prompts=$(helm template kevin "$chart_directory" | grep "promptPrefix:" | grep -c "Today is {{current_date}}" || true)
if [ "$dated_prompts" -ne 5 ]; then
    echo "Expected 5 prompts with today's date, found $dated_prompts."
    exit 1
fi

node tests/test_pictures.js
node tests/test_chats.js
node tests/test_render_config.js
