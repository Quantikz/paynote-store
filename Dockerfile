FROM node:22-alpine AS build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm test && npx vite build

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server ./
COPY frontend/vercel.json frontend/package.json /app/frontend/
COPY frontend/src/core.js /app/frontend/src/core.js
COPY --from=build /app/frontend/dist /app/frontend/dist
USER node
EXPOSE 8080
CMD ["node", "src/index.js"]
