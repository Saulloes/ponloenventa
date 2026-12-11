# Ponlo en venta — servidor + web. Linux, sin nada de la Mac.
# La llave llega por variable de entorno del proveedor (VERTEX_API_KEY) y el proyecto por VERTEX_PROJECT.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY server ./server
COPY web ./web
ENV PORT=8080 DATA_DIR=/app/data/jobs
RUN mkdir -p /app/data/jobs && chown -R node:node /app
USER node
EXPOSE 8080
CMD ["node", "server/index.mjs"]
