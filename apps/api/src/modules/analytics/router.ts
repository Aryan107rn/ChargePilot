import { Router } from 'express';
import { z } from 'zod';
import { formatAnalyticsCsv, updateCalibrationFactor } from '../analytics/engines.js';
import { randomUUID } from 'node:crypto';
import type { JourneyAnalyticsReportDTO } from '@chargepilot/shared';
import { historyOwner, listDocuments, putDocument, deleteDocument } from '../../shared/documents.js';
import type { NotificationDeduplicator } from '../notifications/engine.js';

const logTripSchema = z.object({
  originLabel: z.string().trim().min(1).max(120),
  destinationLabel: z.string().trim().min(1).max(120),
  actualDistanceKm: z.number().positive().max(5000),
  predictedEnergyKwh: z.number().min(0).max(1000),
  actualEnergyKwh: z.number().positive().max(1000),
  chargingSessionCount: z.number().int().min(0).max(30).default(0),
  totalChargeTimeMin: z.number().int().min(0).max(2000).default(0),
  predictedCostInr: z.number().min(0).max(50000).default(0),
  actualCostInr: z.number().min(0).max(50000).default(0),
  completedAt: z.string().optional(),
});

export function createNotificationsRouter(dedup: NotificationDeduplicator): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ notifications: dedup.list() });
  });

  router.post('/:id/read', (req, res) => {
    const id = req.params.id;
    const item = id ? dedup.markRead(id) : null;
    if (!item) {
      res.status(404).json({ code: 'NOT_FOUND', message: 'Notification not found' });
      return;
    }
    res.json({ notification: item });
  });

  router.post('/read-all', (_req, res) => {
    res.json({ marked: dedup.markAllRead() });
  });

  return router;
}

export function createAnalyticsRouter(): Router {
  const router = Router();

  router.get('/summary', async (req, res) => {
    const reports = await listDocuments<JourneyAnalyticsReportDTO>(historyOwner(req, res), 'history');
    const totalDistanceKm = Math.round(reports.reduce((acc, r) => acc + r.actualDistanceKm, 0) * 10) / 10;
    const totalEnergyKwh = Math.round(reports.reduce((acc, r) => acc + r.actualEnergyKwh, 0) * 10) / 10;
    const totalCostInr = Math.round(reports.reduce((acc, r) => acc + r.actualCostInr, 0));
    const totalChargeTimeMin = reports.reduce((acc, r) => acc + r.totalChargeTimeMin, 0);
    const avgWhPerKm =
      reports.length > 0 && totalDistanceKm > 0
        ? Math.round((totalEnergyKwh * 1000) / totalDistanceKm)
        : null;
    const avgErrorPct =
      reports.length > 0
        ? Math.round((reports.reduce((acc, r) => acc + r.predictedVsActualErrorPct, 0) / reports.length) * 10) / 10
        : null;
    const avgEfficiencyScore =
      reports.length > 0
        ? Math.round(reports.reduce((acc, r) => acc + r.efficiencyScore, 0) / reports.length)
        : null;

    res.json({
      tripCount: reports.length,
      totalDistanceKm,
      totalEnergyKwh,
      totalCostInr,
      totalChargeTimeMin,
      avgWhPerKm,
      avgErrorPct,
      avgEfficiencyScore,
      reports,
      note: 'Your completed trips update your history and efficiency estimates.',
    });
  });

  router.post('/trips', async (req, res) => {
    const parsed = logTripSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'VALIDATION_ERROR',
        message: 'Invalid trip record values',
        issues: parsed.error.issues,
      });
      return;
    }
    const owner = historyOwner(req, res);
    const analyticsReportsStore = await listDocuments<JourneyAnalyticsReportDTO>(owner, 'history');
    const d = parsed.data;
    const predictedKwh = d.predictedEnergyKwh > 0 ? d.predictedEnergyKwh : d.actualEnergyKwh;
    const calib = updateCalibrationFactor({
      currentFactor: analyticsReportsStore[0]?.updatedCalibrationFactor ?? 1.0,
      sampleCount: analyticsReportsStore.length,
      predictedEnergyKwh: predictedKwh,
      actualEnergyKwh: d.actualEnergyKwh,
    });
    const errorPct =
      predictedKwh > 0
        ? Math.round(((d.actualEnergyKwh - predictedKwh) / predictedKwh) * 1000) / 10
        : 0;

    const record = {
      tripId: `trip-${randomUUID()}`,
      originLabel: d.originLabel,
      destinationLabel: d.destinationLabel,
      actualDistanceKm: Math.round(d.actualDistanceKm * 10) / 10,
      predictedEnergyKwh: Math.round(predictedKwh * 10) / 10,
      actualEnergyKwh: Math.round(d.actualEnergyKwh * 10) / 10,
      avgWhPerKm: Math.round((d.actualEnergyKwh * 1000) / d.actualDistanceKm),
      predictedVsActualErrorPct: errorPct,
      chargingSessionCount: d.chargingSessionCount,
      totalChargeTimeMin: d.totalChargeTimeMin,
      predictedCostInr: Math.round(d.predictedCostInr),
      actualCostInr: Math.round(d.actualCostInr),
      efficiencyScore: Math.max(40, Math.min(100, Math.round(100 - Math.abs(errorPct) * 1.4))),
      updatedCalibrationFactor: calib.factor,
      completedAt: d.completedAt ?? new Date().toISOString(),
    };

    await putDocument(owner, 'history', record.tripId, record);
    res.status(201).json({ report: record });
  });

  router.delete('/trips/:tripId', async (req, res) => {
    const removed = await deleteDocument(historyOwner(req, res), 'history', String(req.params.tripId));
    if (!removed) { res.status(404).json({ code: 'NOT_FOUND', message: 'Trip record not found' }); return; }
    res.status(204).send();
  });

  router.get('/export', async (req, res) => {
    const analyticsReportsStore = await listDocuments<JourneyAnalyticsReportDTO>(historyOwner(req, res), 'history');
    const format = req.query.format === 'csv' ? 'csv' : 'json';
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="chargepilot-analytics.csv"');
      res.send(formatAnalyticsCsv(analyticsReportsStore));
      return;
    }
    res.json({ reports: analyticsReportsStore });
  });

  return router;
}
