import express from "express"
import { dbConnect } from "./config/dbConnect.js";
import { connectRabbitMQ } from "./config/rabbitmq.js";
import cors from "cors";
import {createClient} from "redis"

import productRouter from "./router/productRouter.js"
import categoryRouter from "./router/categoryRouter.js"

import http from "http"
import { Server } from "socket.io";
import { app, restoreLiveAuctionTimers, server } from "./config/socket.js";
import dns from "dns"

dns.setServers([
    '1.1.1.1',
    '8.8.8.8'
])


const port = process.env.PORT

app.use(express.json());
app.use(cors())

dbConnect()
    .then(() => restoreLiveAuctionTimers())
    .catch((err) => console.log("DB connection error:", err.message));
connectRabbitMQ();

app.use("/api/product", productRouter)
app.use("/api/categories", categoryRouter)

app.use((err, req, res, next) => {
    const status = res.statusCode >= 400 ? res.statusCode : 500;
    res.status(status).json({
        message: err.message || "Internal Server Error"
    });
});

export const client = createClient({
    url:`${process.env.REDIS_URL}`
})

client.connect().then(() =>  console.log("Connected to redis"))


server.listen(port, () => {
    console.log("Product server running on :",port)
})
