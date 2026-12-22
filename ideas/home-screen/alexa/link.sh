#!/bin/bash
# Makes the small free relay that Amazon insists on between Alexa and your home. Run it in AWS CloudShell:
#   bash link.sh <skill ID> <your home link's address>
# Running it again updates it.
set -euo pipefail
stop() { echo "$*" >&2; exit 1; }
skill=${1:-}; door=${2:-}; door=${door%/}
[[ $skill =~ ^amzn1\.ask\.skill\.[0-9a-f-]+$ ]] || stop "First give the skill ID. It starts with amzn1.ask.skill."
[[ $door =~ ^https://[a-z0-9.-]+$ ]] || stop "Then give your home link's address, like https://home-link.example.workers.dev"
# Skills in English (India) and English (UK) must live in Ireland.
export AWS_REGION=eu-west-1 AWS_DEFAULT_REGION=eu-west-1 AWS_PAGER=""
name=home-screen-alexa
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

cat > "$work/lambda_function.py" <<'PY'
import json, os, urllib.error, urllib.request

def fail(directive, kind, text):
    header = {**directive["header"], "namespace": "Alexa", "name": "ErrorResponse"}
    return {"event": {"header": header, "payload": {"type": kind, "message": text}}}

def lambda_handler(event, context):
    d = event["directive"]
    scope = d.get("endpoint", {}).get("scope") or d["payload"].get("scope") or d["payload"].get("grantee") or {}
    request = urllib.request.Request(
        os.environ["DOOR"] + "/api/alexa/smart_home", json.dumps(event).encode(),
        {"content-type": "application/json", "authorization": "Bearer " + scope.get("token", ""), "user-agent": "home-screen"})
    try:
        with urllib.request.urlopen(request, timeout=7) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return fail(d, "INVALID_AUTHORIZATION_CREDENTIAL", "Link the skill again")
        return fail(d, "BRIDGE_UNREACHABLE", "The home isn't answering")
    except (OSError, ValueError):
        return fail(d, "BRIDGE_UNREACHABLE", "The home isn't answering")
PY
(cd "$work" && python3 -c "import zipfile; zipfile.ZipFile('code.zip', 'w').write('lambda_function.py')")

echo "1 of 3. Permission to run"
if ! role=$(aws iam get-role --role-name "$name" --query Role.Arn --output text 2>/dev/null); then
  role=$(aws iam create-role --role-name "$name" --query Role.Arn --output text --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}')
  echo "Waiting for Amazon to notice it"; sleep "${WAIT:-12}"
fi
aws iam attach-role-policy --role-name "$name" --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole

echo "2 of 3. The relay"
if aws lambda get-function --function-name "$name" >/dev/null 2>&1; then
  aws lambda update-function-code --function-name "$name" --zip-file "fileb://$work/code.zip" >/dev/null
  aws lambda wait function-updated --function-name "$name"
  aws lambda update-function-configuration --function-name "$name" --environment "Variables={DOOR=$door}" >/dev/null
else
  aws lambda create-function --function-name "$name" --runtime python3.13 --handler lambda_function.lambda_handler --timeout 8 \
    --role "$role" --zip-file "fileb://$work/code.zip" --environment "Variables={DOOR=$door}" >/dev/null
fi

echo "3 of 3. Letting only your skill use it"
aws lambda remove-permission --function-name "$name" --statement-id alexa >/dev/null 2>&1 || true
aws lambda add-permission --function-name "$name" --statement-id alexa --action lambda:InvokeFunction \
  --principal alexa-connectedhome.amazon.com --event-source-token "$skill" >/dev/null
echo
echo "Done. Paste this into the skill's Default endpoint:"
aws lambda get-function --function-name "$name" --query Configuration.FunctionArn --output text
