FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
COPY . /app
RUN npm install
RUN npm run build -w @knowledgehub/api
CMD ["node", "apps/api/dist/main.js"]
