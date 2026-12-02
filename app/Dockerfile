FROM node:20-alpine

# Инструменты для компиляции нативного модуля argon2
RUN apk add --no-cache python3 make g++

WORKDIR /usr/src/app

COPY package*.json ./
RUN npm install --omit=dev

COPY . .

USER node

EXPOSE 3000
CMD ["npm", "start"]
