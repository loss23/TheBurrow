#!/bin/sh
# server/logic.js is the master copy; the website uses the same rules.
cp "$(dirname "$0")/server/logic.js" "$(dirname "$0")/public/js/logic.js"
echo "Copied server/logic.js to public/js/logic.js"
