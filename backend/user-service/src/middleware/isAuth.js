import jwt from "jsonwebtoken"
import { USER } from "../models/UserModel.js";

export const isAuth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return res.status(401).json({ message: "Not authorized, no token" });
    }

    try {
        const token = authHeader.split(" ")[1];
        const decode = jwt.verify(token, process.env.JWT_SECRET);
        const userId = decode.user?._id || decode.id;
        const user = userId ? await USER.findById(userId).select("-__v") : null;

        if (!user) {
            return res.status(401).json({ message: "Not authorized, user not found" });
        }

        req.user = user;
        next();
    } catch {
        return res.status(401).json({ message: "Not authorized, token failed" });
    }
}

export const isAdmin = (req, res, next) => {
    if (!req.user?.isAdmin) {
        return res.status(403).json({
            message: "user not Admin"
        })
    }
    next()
}