import mongoose from "mongoose";
import cloudinary from "../config/cloudinary.js";
import { clearAuctionTimer, io, startAuctionTimer } from "../config/socket.js";
import { BID } from "../model/bidModel.js";
import { PRODUCT } from "../model/productModel.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { uploadOnCloudinary } from "../middleware/multer.js";
import { publishToQueue } from "../config/rabbitmq.js";
import { client } from "../index.js";
import { getUserById } from "../config/userService.js";
import console from "console";

const invalidateProductsCache = async () => {
    const keys = await client.keys("products:*");
    if (keys.length > 0) {
        await client.del(keys);
    }
};

const createProduct = asyncHandler(async (req, res) => {
    const { name, description, starting_price, duration, durationType, category } = req.body;
    const user = req.user;

    if (!name || !starting_price || !duration) {
        return res.status(400).json({
            message: "Please provide all required fields"
        });
    }

    const parsedStartingPrice = Number(starting_price);
    const parsedDuration = Number(duration);
    if (!Number.isFinite(parsedStartingPrice) || parsedStartingPrice < 1) {
        return res.status(400).json({
            message: "Starting price must be at least 1"
        });
    }
    if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
        return res.status(400).json({
            message: "Duration must be a positive number"
        });
    }

    const images = req.files || [];
    if (images.length === 0) {
        return res.status(400).json({
            message: "At least one product image is required"
        });
    }

    const images_urls = await Promise.all(
        images.map(async (image) => {
            if (image.path && image.path.startsWith("http")) {
                return { secure_url: image.path, public_id: image.filename };
            }
            return uploadOnCloudinary(image.path);
        })
    );

    let durationInMs;
    if (durationType === "hr") {
        durationInMs = parsedDuration * 60 * 60 * 1000;
    } else if (durationType === "min") {
        durationInMs = parsedDuration * 60 * 1000;
    } else {
        return res.status(400).json({
            message: "Invalid duration type"
        });
    }

    const endTime = new Date(Date.now() + durationInMs);

    const product = await PRODUCT.create({
        name,
        description,
        images: images_urls
            .filter(Boolean)
            .map((image) => ({
                url: image.secure_url,
                id: image.public_id
            })),
        starting_price: parsedStartingPrice,
        duration: durationInMs,
        endTime,
        owner: user._id,
        category: category || undefined
    });

    await invalidateProductsCache();

    await publishToQueue("welcome-queue", {
        to: req.user.email,
        subject: "Thank For Post Product ",
        body: `Thank you ${req.user.email} for add new item in BidIT platform and your product Id is ${product.id}`
    });

    return res.status(201).json({
        message: "Product created Successfully",
        product
    });
});

const deleteProduct = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
        return res.status(400).json({ message: "Valid product id is required" });
    }

    const existedProduct = await PRODUCT.findById(id);

    if (!existedProduct) {
        return res.status(404).json({ message: "Product Not Exist" });
    }

    const isOwner = existedProduct.owner?.toString() === req.user._id.toString();
    if (!isOwner && !req.user.isAdmin) {
        return res.status(403).json({ message: "User Not Authorized" });
    }

    if (Array.isArray(existedProduct.images) && existedProduct.images.length > 0) {
        await Promise.allSettled(
            existedProduct.images
                .filter((img) => img?.id)
                .map((img) => cloudinary.uploader.destroy(img.id))
        );
    }

    clearAuctionTimer(id);
    const deletedProduct = await PRODUCT.findByIdAndDelete(id);
    await invalidateProductsCache();

    return res.status(200).json({
        message: "Product deleted successfully",
        deletedProduct
    });
});

const GetAllProduct = asyncHandler(async (req, res) => {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = 10;
    const skip = (page - 1) * limit;

    const cacheKey = `products:page=${page}`;
    const cache = await client.get(cacheKey);

    if (cache) {
        return res.status(200).json({
            message: `Page ${page}`,
            products: JSON.parse(cache)
        });
    }

    const products = await PRODUCT
        .find()
        .populate("category")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();

    await client.setEx(cacheKey, 3600, JSON.stringify(products));

    console.log(products)

    return res.status(200).json({
        message: "Fetching All Products",
        products
    });
});

const getLiveProducts = asyncHandler(async (req, res) => {
    const products = await PRODUCT.find({
        status: "live"
    }).populate("category");

    return res.status(200).json({
        message: "Fetched Live Products",
        products
    });
});

const getMyProducts = asyncHandler(async (req, res) => {
    const userId = req.user._id;

    const products = await PRODUCT.find({
        owner: userId
    }).populate("category");

    return res.status(200).json({
        message: "Fetched my products",
        products
    });
});

const getMyWinProducts = asyncHandler(async (req, res) => {
    const products = await PRODUCT.find({
        status: "ended",
        AuctionWinner: req.user._id
    })
        .populate("category")
        .sort({ updatedAt: -1 });

    return res.status(200).json({
        message: "Fetched won products",
        products
    });
});

const getProductById = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!id || !mongoose.isValidObjectId(id)) {
        return res.status(400).json({
            message: "Valid product id is required"
        });
    }

    const product = await PRODUCT.findById(id).populate("category");

    if (!product) {
        return res.status(404).json({
            message: "Product not found"
        });
    }

    return res.status(200).json({
        message: "Fetching product by id",
        product
    });
});

const startAuction = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!id || !mongoose.isValidObjectId(id)) {
        return res.status(400).json({
            message: "Valid id is required to start the auction"
        });
    }

    const product = await PRODUCT.findById(id);

    if (!product) {
        return res.status(404).json({
            message: "Product not found"
        });
    }

    if (product.status === "live") {
        return res.status(400).json({
            message: "Auction already started"
        });
    }

    if (product.status === "ended") {
        return res.status(400).json({
            message: "Auction has already ended"
        });
    }

    if (req.user?.isAdmin !== true && product.owner?.toString() !== req.user?._id?.toString()) {
        return res.status(403).json({
            message: "You are not authorized to start the auction"
        });
    }

    product.status = "live";
    product.endTime = new Date(Date.now() + product.duration);

    await product.save();
    await invalidateProductsCache();

    startAuctionTimer(product._id.toString(), Math.floor(product.duration / 1000));

    io.to(id).emit("auctionStarted", {
        productId: id,
        endTime: product.endTime
    });

    return res.status(200).json({
        message: "Auction started successfully",
        product
    });
});

const endAuction = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!id || !mongoose.isValidObjectId(id)) {
        return res.status(400).json({ message: "Valid product id is required" });
    }

    const product = await PRODUCT.findById(id);

    if (!product) {
        return res.status(404).json({ message: "Product not found" });
    }

    if (product.status !== "live") {
        return res.status(400).json({ message: "Auction is not live" });
    }

    if (req.user?.isAdmin !== true && product.owner?.toString() !== req.user?._id?.toString()) {
        return res.status(403).json({ message: "You are not authorized to end the auction" });
    }

    clearAuctionTimer(id);

    const highestBid = await BID.findOne({ product: id }).sort({ amount: -1 });

    product.status = "ended";
    const winner = highestBid
        ? await getUserById(highestBid.bidder.toString(), req.headers.authorization)
        : null;

    if (highestBid) {
        product.currentBid = highestBid.amount;
        product.AuctionWinner = highestBid.bidder;
    }

    await product.save();
    await invalidateProductsCache();

    io.to(id).emit("auctionEnded", {
        productId: id,
        winner,
        amount: highestBid?.amount || 0
    });

    return res.status(200).json({
        message: "Auction ended successfully",
        product
    });
});

const placeBid = asyncHandler(async (req, res) => {
    const bidderId = req.user?._id;
    const { id: productId } = req.params;
    const { amount } = req.body;

    if (!bidderId) {
        return res.status(401).json({ message: "unauthorized" });
    }

    if (!productId || !mongoose.isValidObjectId(productId)) {
        return res.status(400).json({ message: "Valid productId is required" });
    }

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
        return res.status(400).json({ message: "Valid positive amount is required for bid" });
    }

    // Atomic conditional update prevents concurrent lower/equal bids from overwriting higher ones
    const updatedProduct = await PRODUCT.findOneAndUpdate(
        {
            _id: productId,
            status: "live",
            endTime: { $gt: new Date() },
            $or: [
                { currentBid: { $gt: 0, $lt: parsedAmount } },
                { currentBid: 0, starting_price: { $lt: parsedAmount } }
            ]
        },
        {
            $set: {
                currentBid: parsedAmount,
                highestBidder: bidderId
            }
        },
        { new: true }
    );

    if (!updatedProduct) {
        const existingProduct = await PRODUCT.findById(productId);
        if (!existingProduct) {
            return res.status(404).json({ message: "Product Not Found" });
        }
        if (existingProduct.status !== "live") {
            return res.status(400).json({ message: "Auction is not live" });
        }
        if (new Date(existingProduct.endTime).getTime() <= Date.now()) {
            return res.status(400).json({ message: "Auction has ended" });
        }
        return res.status(400).json({
            message: "You cannot bid less than or equal to the current bid"
        });
    }

    const bid = await BID.create({
        product: productId,
        bidder: bidderId,
        amount: parsedAmount
    });

    await invalidateProductsCache();

    io.to(productId).emit("bidPlaced", {
        productId,
        amount: parsedAmount,
        bidder: bid.bidder
    });

    return res.status(201).json({
        success: true,
        message: "Bid placed Successfully",
        bid
    });
});

const getProductBids = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
        return res.status(400).json({ message: "Valid product id is required" });
    }

    const bids = await BID.find({ product: id }).sort({ amount: -1, createdAt: -1 });

    return res.status(200).json({
        message: "Fetched product bids",
        bids
    });
});

const getAuctionWinner = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
        return res.status(400).json({ message: "Valid product id is required" });
    }

    const product = await PRODUCT.findById(id);
    if (!product) {
        return res.status(404).json({ message: "Product not found" });
    }

    if (product.status !== "ended") {
        return res.status(400).json({ message: "Auction has not ended yet" });
    }

    const winner = product.AuctionWinner
        ? await getUserById(product.AuctionWinner.toString(), req.headers.authorization)
        : null;

    return res.status(200).json({
        message: "Fetched auction winner",
        winner,
        amount: product.currentBid || 0
    });
});

export {
    createProduct,
    deleteProduct,
    GetAllProduct,
    getLiveProducts,
    getMyProducts,
    getMyWinProducts,
    startAuction,
    placeBid,
    getProductById,
    endAuction,
    getProductBids,
    getAuctionWinner
};