"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.customerPresenceRoutes = void 0;
const express_1 = require("express");
const validate_1 = require("../../../common/middleware/validate");
const customer_presence_controller_1 = require("../controllers/customer-presence.controller");
const presence_validator_1 = require("../validators/presence.validator");
const router = (0, express_1.Router)();
// Public customer-facing presence endpoints (registered BEFORE /:astrologerId routes!)
router.get('/online', (0, validate_1.validate)({ query: presence_validator_1.onlineAstrologersQuerySchema }), customer_presence_controller_1.customerPresenceController.getOnlineAstrologers);
router.get('/presence/bulk', (0, validate_1.validate)({ query: presence_validator_1.bulkPresenceQuerySchema }), customer_presence_controller_1.customerPresenceController.getBulkPresence);
router.post('/presence/bulk', (0, validate_1.validate)({ body: presence_validator_1.bulkPresenceBodySchema }), customer_presence_controller_1.customerPresenceController.getBulkPresence);
router.get('/:id(\\d+)/presence', customer_presence_controller_1.customerPresenceController.getSinglePresence);
exports.customerPresenceRoutes = router;
