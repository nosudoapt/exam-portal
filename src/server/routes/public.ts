import { Router } from "express";
import { query } from "../db.js";
import type { PublicExam } from "../../types/api-contract.js";

export const publicRouter = Router();

publicRouter.get("/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    res.json({
      ok: true,
      db: "ok",
      region: process.env.NEON_REGION || "aws-ap-southeast-1",
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    console.error("health check failed", err);
    res.status(503).json({ error: "internal_error", message: "Database unreachable" });
  }
});

publicRouter.get("/public/exam", async (req, res) => {
  try {
    const examId = typeof req.query.examId === "string" ? req.query.examId : null;
    const examRes = examId
      ? await query<{
          id: string;
          title: string;
          description: string;
          instructions: string;
          duration_minutes: number;
          opens_at: Date | null;
          closes_at: Date | null;
          published: boolean;
        }>(
          `SELECT id, title, description, instructions, duration_minutes, opens_at, closes_at, published
           FROM exams WHERE id = $1 AND published = true LIMIT 1`,
          [examId]
        )
      : await query<{
          id: string;
          title: string;
          description: string;
          instructions: string;
          duration_minutes: number;
          opens_at: Date | null;
          closes_at: Date | null;
          published: boolean;
        }>(
          `SELECT id, title, description, instructions, duration_minutes, opens_at, closes_at, published
           FROM exams WHERE published = true ORDER BY created_at DESC LIMIT 1`
        );

    if (examRes.rowCount === 0) {
      res.status(404).json({ error: "no_published_exam", message: "No published exam is currently available." });
      return;
    }

    const exam = examRes.rows[0];
    const statsRes = await query<{ question_count: string; total_marks: string }>(
      `SELECT COUNT(*)::text AS question_count, COALESCE(SUM(marks), 0)::text AS total_marks
       FROM questions WHERE exam_id = $1`,
      [exam.id]
    );

    const now = Date.now();
    const opensAt = exam.opens_at ? new Date(exam.opens_at) : null;
    const closesAt = exam.closes_at ? new Date(exam.closes_at) : null;
    const registrationOpen =
      exam.published &&
      (!opensAt || now >= opensAt.getTime()) &&
      (!closesAt || now <= closesAt.getTime());

    const payload: PublicExam = {
      id: exam.id,
      title: exam.title,
      description: exam.description,
      durationMinutes: exam.duration_minutes,
      questionCount: Number(statsRes.rows[0]?.question_count ?? 0),
      totalMarks: Number(statsRes.rows[0]?.total_marks ?? 0),
      instructions: exam.instructions,
      opensAt: opensAt ? opensAt.toISOString() : null,
      closesAt: closesAt ? closesAt.toISOString() : null,
      registrationOpen,
    };
    res.json(payload);
  } catch (err) {
    console.error("GET /public/exam error", err);
    res.status(500).json({ error: "internal_error" });
  }
});

publicRouter.get("/images/:id", async (req, res) => {
  try {
    const id = req.params.id;
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const imgRes = await query<{ content_type: string; data: Buffer }>(
      `SELECT content_type, data FROM images WHERE id = $1`,
      [id]
    );
    if (imgRes.rowCount === 0) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    const img = imgRes.rows[0];
    res.setHeader("Content-Type", img.content_type);
    res.setHeader("Cache-Control", "public, max-age=86400, immutable");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    res.send(img.data);
  } catch (err) {
    console.error("GET /images/:id error", err);
    res.status(500).json({ error: "internal_error" });
  }
});
