#!/bin/zsh -l
# Finder entry point for the local development model on macOS.
set -eu
cd "${0:A:h}/.."
exec npm run local
