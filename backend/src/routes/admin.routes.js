const express = require('express');
const { createProduct, updateProduct } = require('../controllers/admin.controller');
const adminAuth = require("../middlewares/adminAuth.middleware");

const router = express.Router();

router.use(adminAuth);

router.post('/products', createProduct);
router.patch('/products/:id', updateProduct);

module.exports = router;
