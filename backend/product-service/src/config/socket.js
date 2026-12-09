import {Server} from "socket.io"
import http from "http"
import express from "express"
import { PRODUCT } from "../model/productModel.js";
import { BID } from "../model/bidModel.js";

const app = express();

const server = http.createServer(app)

const io = new Server(server,{
    cors:{
        origin:"http://localhost:5173",
    }
});

const userSocketMap = {};
const auctionTimers = {};

export const getReceiverSocketId = (receiverId) => {
    return userSocketMap[receiverId];
}

io.on("connection", (socket) => {
    const userId = socket.handshake.query.userId;

    if (userId && userId !== "undefined") {
        userSocketMap[userId] = socket.id;
    }

    socket.on("joinBid", (productId) => {
        if (productId) {
            socket.join(productId);
        }
    });

    socket.on("leaveBid", (productId) => {
        if (productId) {
            socket.leave(productId);
        }
    });

    socket.on("disconnect", () => {
        if (userId && userSocketMap[userId] === socket.id) {
            delete userSocketMap[userId];
        }
    });
});

export const clearAuctionTimer = (productId) => {
    if (auctionTimers[productId]) {
        clearInterval(auctionTimers[productId].interval);
        delete auctionTimers[productId];
    }
};

const finalizeAuction = async (productId) => {
    const product = await PRODUCT.findById(productId);

    if (!product || product.status === "ended") {
        return;
    }

    const highestBid = await BID.findOne({ product: productId }).sort({ amount: -1 });

    product.status = "ended";

    if (highestBid) {
        product.currentBid = highestBid.amount;
        product.AuctionWinner = highestBid.bidder;
    }

    await product.save();

    io.to(productId).emit("auctionEnded", {
        productId,
        winner: highestBid?.bidder || null,
        amount: highestBid?.amount || 0
    });

    console.log(`Auction ended for ${productId}`);
};

export const startAuctionTimer = (productId, seconds) => {
    clearAuctionTimer(productId);

    const endTimer = Date.now() + Math.max(0, seconds) * 1000;
    auctionTimers[productId] = {};

    auctionTimers[productId].interval = setInterval(async () => {
        try {
            const remaining = endTimer - Date.now();
            io.to(productId).emit("countdown", { remaining: Math.max(0, remaining) });

            if (remaining <= 0) {
                clearAuctionTimer(productId);
                await finalizeAuction(productId);
            }
        } catch (error) {
            console.log("Auction Timer Error", error.message);
        }
    }, 1000);
};

export const restoreLiveAuctionTimers = async () => {
    try {
        const liveProducts = await PRODUCT.find({ status: "live" }).select("_id endTime");
        const now = Date.now();

        for (const product of liveProducts) {
            const remainingMs = new Date(product.endTime).getTime() - now;
            const id = product._id.toString();

            if (remainingMs <= 0) {
                await finalizeAuction(id);
            } else {
                startAuctionTimer(id, Math.ceil(remainingMs / 1000));
            }
        }
    } catch (error) {
        console.log("Failed to restore live auction timers", error.message);
    }
};

export {app, io, server}

