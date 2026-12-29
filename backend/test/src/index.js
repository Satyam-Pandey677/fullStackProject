import express from "express"
import mongoose from "mongoose"
const app = express()
import dns from "dns"

dns.setServers([
    '1.1.1.1',
    '8.8.8.8'
])

const connect = async () => {
    const connect =  mongoose.connect("mongodb+srv://skullgaming677:satyam9404@cluster0.ulbb6wi.mongodb.net/food")

    if(connect) {
        console.log("connection success");
    }
}

connect()