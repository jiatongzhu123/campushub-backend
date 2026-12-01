import express = require("express");
import healthController = require("../controllers/health.controller");
import sanitize = require("../middleware/sanitize");

const router: express.Router = express.Router();

router.get("/health", sanitize(), healthController.getHealth);

export = router;
