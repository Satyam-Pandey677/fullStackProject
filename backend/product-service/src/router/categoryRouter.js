import { Router } from "express";
import { isAdmin, isAuth } from "../middleware/isAuth.js";
import { createCategory, deleteCategory, fetchCategories } from "../controller/categoryController.js";

const router = Router();

router.route("/create").post(isAuth, isAdmin, createCategory)
router.route("/").get(isAuth, fetchCategories)
router.route("/:id").delete(isAuth, isAdmin, deleteCategory)

export default router