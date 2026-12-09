
import crypto from "crypto";
import mongoose from "mongoose";
import { client } from "../index.js";
import jwt from "jsonwebtoken"
import { USER } from "../models/UserModel.js";
import { publishToQueue } from "../config/rabbitmq.js";
import { asyncHandler } from "../utils/asyncHandler.js";

const MAX_OTP_ATTEMPTS = 5;

const getToken = (user) => {
    const payload = {
        user: {
            _id: user._id,
            name: user.name,
            email: user.email,
            isAdmin: user.isAdmin,
        }
    };
    return jwt.sign(payload, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRE
    });
}

export const sendOtp = asyncHandler(async (req, res) => {
    const rawEmail = req.body?.email;
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";

    if (!email) {
        return res.status(400).json({
            message: "Email is required"
        });
    }

    const rateLimitKey = `ratelimit:${email}`;
    const rateLimit = await client.get(rateLimitKey);

    if (rateLimit) {
        return res.status(429).json({
            message: "Too many requests. Please wait before requesting a new OTP"
        });
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpKey = `otp:${email}`;
    const attemptsKey = `otp_attempts:${email}`;

    await client.set(otpKey, otp, { EX: 300 });
    await client.del(attemptsKey);
    await client.set(rateLimitKey, "true", { EX: 60 });

    const message = {
        to: email,
        subject: "Sending Verification Code",
        body: `Your OTP is ${otp}`
    };

    await publishToQueue("send-otp", message);

    return res.status(200).json({
        message: "OTP sent to your email"
    });
});

export const verifyOtp = asyncHandler(async (req, res) => {
    const rawEmail = req.body?.email;
    const email = typeof rawEmail === "string" ? rawEmail.trim().toLowerCase() : "";
    const otp = req.body?.otp != null ? String(req.body.otp).trim() : "";

    if (!email || !otp) {
        return res.status(400).json({
            message: "Email and OTP are required"
        });
    }

    const otpKey = `otp:${email}`;
    const attemptsKey = `otp_attempts:${email}`;
    const storedOtp = await client.get(otpKey);

    if (!storedOtp) {
        return res.status(400).json({
            message: "OTP expired or not valid"
        });
    }

    if (otp !== storedOtp) {
        const attempts = await client.incr(attemptsKey);
        if (attempts === 1) {
            await client.expire(attemptsKey, 300);
        }
        if (attempts >= MAX_OTP_ATTEMPTS) {
            await client.del(otpKey);
            await client.del(attemptsKey);
            return res.status(429).json({
                message: "Too many invalid OTP attempts. Please request a new OTP."
            });
        }
        return res.status(400).json({
            message: "OTP not valid"
        });
    }

    await client.del(otpKey);
    await client.del(attemptsKey);

    let user = await USER.findOne({ email });
    if (user == null) {
        const name = email.slice(0, 8);
        user = await USER.create({ name, email });

        const message = {
            to: email,
            subject: "Welcome in BidIT",
            body: `Thank you for Creating profile in BidIT ${email}`
        };

        await publishToQueue("welcome-queue", message);
    }

    const token = getToken(user);

    return res.status(200).json({
        message: "user verified successfully",
        user,
        token
    });
});

export const profile = asyncHandler(async (req, res) => {
    const user = req.user;

    if (!user) {
        return res.status(401).json({
            message: "User not authorized"
        });
    }

    return res.status(200).json({
        message: "Your Profile",
        user
    });
});

export const userById = asyncHandler(async (req, res) => {
    const { id } = req.params;

    if (!id || !mongoose.isValidObjectId(id)) {
        return res.status(400).json({
            message: "Valid user id is required"
        });
    }

    const user = await USER.findById(id).select("-__v");

    if (!user) {
        return res.status(404).json({
            message: "User not found"
        });
    }

    return res.status(200).json({
        message: "User By Id",
        user
    });
});

export const updateProfile = asyncHandler(async (req, res) => {
    const { name, phone } = req.body;
    const id = req.user?._id;

    if (!id) {
        return res.status(401).json({
            message: "User not authorized"
        });
    }

    const updates = {};
    if (name !== undefined) updates.name = name;
    if (phone !== undefined) updates.phone = phone;

    const user = await USER.findByIdAndUpdate(
        id,
        updates,
        { new: true, runValidators: true }
    ).select("-__v");

    if (!user) {
        return res.status(404).json({
            message: "User not found"
        });
    }

    return res.status(200).json({
        message: "profile updated",
        user
    });
});

export const getAllUser = asyncHandler(async (req, res) => {
    const users = await USER.find({}).select("-__v");

    return res.status(200).json({
        message: "All Users Fetched",
        users
    });
});


