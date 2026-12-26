FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
COPY public ./public
COPY drizzle ./drizzle
RUN mkdir -p /data && chown -R node:node /app /data
USER node
ENV PORT=3000 DB_PATH=/data/krikbuzz.sqlite
EXPOSE 3000
VOLUME ["/data"]
CMD ["node","src/server.js"]
