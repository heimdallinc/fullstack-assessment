const express = require('express');
const { createProduct, updateProduct } = require('../controllers/admin.controller');

const router = express.Router();

router.post('/products', createProduct);
router.patch('/products/:id', updateProduct);

module.exports = router;
