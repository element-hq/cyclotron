#!/bin/sh
# Render homeserver.yaml for synapse$N from the template, make keys, run.
set -e
mkdir -p /data
if [ ! -f /data/homeserver.yaml ]; then
  sed -e "s/@N@/$N/g" -e "s/@ARCH@/$ARCH/g" /cfg/homeserver.yaml.tmpl > /data/homeserver.yaml
  if [ "$ARCH" = lepton ]; then
    printf 'experimental_features:\n  msc4242_enabled: true\n  msc3575_enabled: true\n' >> /data/homeserver.yaml
  else
    printf 'experimental_features:\n  photon_shared_to_device_enabled: true\n  fermion_arbiter_enabled: true\n' >> /data/homeserver.yaml
  fi
fi
python -m synapse.app.homeserver -c /data/homeserver.yaml --generate-keys
exec python -m synapse.app.homeserver -c /data/homeserver.yaml
