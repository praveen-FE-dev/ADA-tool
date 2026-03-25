#!/bin/bash
# Scans the current Chrome tab for ADA issues
# Usage:
#   ./scan.sh            — scans current tab
#   ./scan.sh https://…  — opens URL and scans it

cd /Users/PM0/ada-tool
node scan.js "$@"
