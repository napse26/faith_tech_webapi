"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminKycController = void 0;
const api_response_1 = require("../../common/types/api-response");
const admin_kyc_service_1 = require("./admin-kyc.service");
exports.adminKycController = {
    async listKycQueue(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.listKycQueue(req.query);
            res.json((0, api_response_1.createSuccessResponse)(data, 'KYC review queue retrieved', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getMaskedKycDetail(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.getMaskedKycDetail(BigInt(String(req.params.astrologerId)));
            res.json((0, api_response_1.createSuccessResponse)(data, 'Masked KYC details retrieved', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getSignedDocumentUrl(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.getSignedDocumentUrl(req, BigInt(String(req.params.astrologerId)), String(req.params.docId));
            res.json((0, api_response_1.createSuccessResponse)(data, 'Signed document URL generated', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async getUnmaskedKyc(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.getUnmaskedKyc(req, BigInt(String(req.params.astrologerId)));
            res.json((0, api_response_1.createSuccessResponse)(data, 'Unmasked KYC retrieved', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async verifyDocument(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.verifyDocument(req, BigInt(String(req.params.astrologerId)), String(req.params.docId), req.body);
            req.adminAuditRecorded = true;
            res.json((0, api_response_1.createSuccessResponse)(data, 'Document verification updated', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async verifyKycRecord(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.verifyKycRecord(req, BigInt(String(req.params.astrologerId)), req.body);
            req.adminAuditRecorded = true;
            res.json((0, api_response_1.createSuccessResponse)(data, 'KYC verification updated', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async verifyQualification(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.verifyQualification(req, BigInt(String(req.params.astrologerId)), String(req.params.qualId), req.body);
            req.adminAuditRecorded = true;
            res.json((0, api_response_1.createSuccessResponse)(data, 'Qualification verification updated', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
    async approveGoLive(req, res, next) {
        try {
            const data = await admin_kyc_service_1.adminKycService.approveGoLive(req, BigInt(String(req.params.astrologerId)));
            req.adminAuditRecorded = true;
            res.json((0, api_response_1.createSuccessResponse)(data, 'Astrologer approved for Go-Live', req.traceId));
        }
        catch (err) {
            next(err);
        }
    },
};
