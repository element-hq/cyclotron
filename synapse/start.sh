#!/bin/sh
# Render homeserver.yaml for synapse$N from the template, make keys, run.
# The tap's /wipe touches /ctl/wipe$N: synapse stops, /data is emptied and
# it starts afresh (the users are re-registered by the tap).
set -e
mkdir -p /data /ctl
trap 'kill $PID 2>/dev/null; exit 0' TERM INT
while true; do
  if [ ! -f /data/homeserver.yaml ]; then
    sed -e "s/@N@/$N/g" -e "s/@ARCH@/$ARCH/g" /cfg/homeserver.yaml.tmpl > /data/homeserver.yaml
    if [ "$ARCH" = lepton ]; then
      printf 'experimental_features:\n  msc4242_enabled: true\n  msc3575_enabled: true\n' >> /data/homeserver.yaml
    else
      printf 'experimental_features:\n  photon_shared_to_device_enabled: true\n  fermion_arbiter_enabled: true\n' >> /data/homeserver.yaml
      # Axion (mailboxes in place of to-device): off unless the playground
      # asked for it (the tap's /wipe?axion=1). A client uses it wherever
      # its server offers it.
      if [ -f /ctl/axion ]; then printf '  axion_enabled: true\n' >> /data/homeserver.yaml; fi
    fi
  fi
  python -m synapse.app.homeserver -c /data/homeserver.yaml --generate-keys
  python -m synapse.app.homeserver -c /data/homeserver.yaml &
  PID=$!
  while [ ! -f /ctl/wipe$N ]; do sleep 1; done
  rm -f /ctl/wipe$N
  kill $PID; wait $PID || true
  rm -rf /data/*
  echo "synapse$N wiped"
done
