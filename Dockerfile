FROM node:22-alpine
WORKDIR /app
COPY package.json server.mjs ./
COPY src ./src
COPY public ./public
ENV PORT=8787
EXPOSE 8787
USER node
CMD ["node", "server.mjs"]
