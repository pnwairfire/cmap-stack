#!/usr/bin/env bash

eval $(python3 -c '
import json, glob, os
files = glob.glob(os.path.expanduser("~/.aws/login/cache/*.json"))
if files:
    files.sort(key=os.path.getmtime, reverse=True)
    with open(files[0]) as f:
        data = json.load(f).get("accessToken", {})
        if data:
            print("export AWS_ACCESS_KEY_ID=" + data["accessKeyId"])
            print("export AWS_SECRET_ACCESS_KEY=" + data["secretAccessKey"])
            print("export AWS_SESSION_TOKEN=" + data["sessionToken"])
')
