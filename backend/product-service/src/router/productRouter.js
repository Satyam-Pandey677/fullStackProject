import { Router } from "express";
import { isAdmin, isAuth } from "../middleware/isAuth.js";
import {
    createProduct,
    deleteProduct,
    endAuction,
    GetAllProduct,
    getAuctionWinner,
    getLiveProducts,
    getMyProducts,
    getMyWinProducts,
    getProductBids,
    getProductById,
    placeBid,
    startAuction
} from "../controller/productController.js";
import { upload } from "../middleware/multer.js";

const router = Router();

router.route("/create-product").post(isAuth, isAdmin, upload.array("images", 4), createProduct);
router.route("/all-products").get(isAuth, GetAllProduct);
router.route("/live-products").get(isAuth, getLiveProducts);
router.route("/my-products").get(isAuth, getMyProducts);
router.route("/my-win-products").get(isAuth, getMyWinProducts);
router.route("/:id/start-auction").post(isAuth, isAdmin, startAuction);
router.route("/:id/end-auction").post(isAuth, isAdmin, endAuction);
router.route("/:id/bid").post(isAuth, placeBid);
router.route("/:id/bids").get(isAuth, getProductBids);
router.route("/:id/winner").get(isAuth, getAuctionWinner);
router.route("/:id").get(isAuth, getProductById).delete(isAuth, deleteProduct);

export default router