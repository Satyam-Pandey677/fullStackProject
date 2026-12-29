import express from "express";
import { dbConnect } from "./config/dbConnect.js";
import userRouter from "./routes/userRouter.js";
import {createClient} from "redis"
import { connectRabbitMQ } from "./config/rabbitmq.js";
import cors from "cors"
import dns from "dns"

const app = express();
const port = process.env.PORT


dns.setServers([
    '1.1.1.1',
    '8.8.8.8'
])

app.use(express.json());
app.use(cors())
connectRabbitMQ();
dbConnect()



export const client = createClient({
    url:`${process.env.REDIS_URL}`
})

client.connect().then(() =>  console.log("Connected to redis"))

app.use("/api/user",userRouter)

app.use((err, req, res, next) => {
    const status = res.statusCode >= 400 ? res.statusCode : 500;
    res.status(status).json({
        message: err.message || "Internal Server Error"
    });
});

app.listen(port, () => {
    console.log("Server running on port: ", port)
})