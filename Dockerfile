FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && mkdir /store && chown node /store
COPY *.js ./
COPY data data
COPY public public
COPY drizzle drizzle
USER node
ENV DB_FILE=/store/twiggy.sqlite PORT=3030
EXPOSE 3030
CMD ["npm","start"]
