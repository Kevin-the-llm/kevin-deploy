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

# A new chart version alone must not restart the chat or the web search.
config_checksums() {
    helm template kevin "$1" --values "$chart_directory/ci/all-parts-values.yaml" | grep "checksum/config:"
}
next_chart=$(mktemp -d)
trap 'rm -rf "$next_chart"' EXIT
cp -R "$chart_directory/." "$next_chart"
sed -i.old 's/^version: .*/version: 999.0.0/' "$next_chart/Chart.yaml"
if [ "$(config_checksums "$chart_directory")" != "$(config_checksums "$next_chart")" ]; then
    echo "A new chart version changes a checksum of the settings, so it restarts pods."
    exit 1
fi

# New code for the pictures or the chats must restart LibreChat's pod, which reads it only at the start.
for script_file in pictures.js chats.js; do
    checksums_before=$(config_checksums "$next_chart")
    echo "// changed" >> "$next_chart/files/$script_file"
    if [ "$checksums_before" = "$(config_checksums "$next_chart")" ]; then
        echo "A change in $script_file does not change a checksum, so the pod keeps the old code."
        exit 1
    fi
done

node tests/test_pictures.js
node tests/test_clean_up.js
node tests/test_chats.js
node tests/test_render_config.js
