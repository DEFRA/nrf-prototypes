ARG PARENT_VERSION=3.2.8-node22.23.5
ARG PORT=3000

FROM defradigital/node-development:${PARENT_VERSION} AS development
ARG PARENT_VERSION
LABEL uk.gov.defra.ffc.parent-image=defradigital/node-development:${PARENT_VERSION}

ARG PORT
ENV PORT=${PORT}

# Kit 13.20.6's shrinkwrap pulls its own dev tooling (cypress) into
# node_modules; skip cypress's ~600 MB binary download, which the kit never runs
ENV CYPRESS_INSTALL_BINARY=0

COPY --chown=node:node package*.json ./
RUN npm install
COPY --chown=node:node ./app ./app
# Content-driven journeys (content/<id>/journey.yaml + markdown) are read at runtime
COPY --chown=node:node ./content ./content

CMD [ "npm", "run", "dev" ]

FROM defradigital/node:${PARENT_VERSION} AS production
ARG PARENT_VERSION
LABEL uk.gov.defra.ffc.parent-image=defradigital/node:${PARENT_VERSION}

# Add curl to template.
# CDP platform healthcheck requirement
USER root
RUN apk add --no-cache curl
USER node

# CDP takes care of https in the nginx layer, so we don't need to force https in the app
ENV USE_HTTPS=false
ENV NODE_ENV=production
ENV CYPRESS_INSTALL_BINARY=0

COPY --from=development /home/node/package*.json ./
COPY --from=development /home/node/app ./app/
COPY --from=development /home/node/content ./content/

# Copy MBTiles files - the COPY will fail if the source directory doesn't exist
COPY --chown=node:node ./tileserver/data/mbtiles ./tileserver/data/mbtiles/

# Validate that MBTiles files were copied successfully
RUN if [ ! -d "./tileserver/data/mbtiles" ] || [ -z "$(ls -A ./tileserver/data/mbtiles)" ]; then \
  echo "ERROR: ./tileserver/data/mbtiles directory is missing or empty after copy." >&2; \
  exit 1; \
fi

# --force: kit 13.20.6's shrinkwrap lists its dev tooling, and npm drops the
# dev flag when it copies those into package-lock.json, so a plain `npm ci`
# fails with EBADPLATFORM on typescript's per-platform binaries
RUN npm ci --omit=dev --force

ARG PORT
ENV PORT=${PORT}
EXPOSE ${PORT}

CMD [ "npm", "start" ]
