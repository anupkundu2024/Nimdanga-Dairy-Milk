import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import {
  User,
  Member,
  Counter,
  audit,
  businessDate,
  getSettings,
  memberStatus,
  transaction,
} from './models.js';
import { authenticate, authorize } from './auth.js';
import {
  read,
  route,
  id,
  httpError,
  editMember,
  newMember,
  importMember,
} from './validation.js';

const admin = [authenticate, authorize('admin')];
const staffProjection = '_id memberCode name joinedOn lastMilkDate suspended';
const escapeSearch = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const csvRequest = z.object({ csv: z.string().min(1).max(400000) }).strict();

export function memberView(member, settings) {
  const data =
    typeof member.toObject === 'function' ? member.toObject() : member;
  return { ...data, status: memberStatus(data, settings) };
}

async function insertMember(input, actor, session, passwordHash) {
  const number = await Counter.findByIdAndUpdate(
    'member-number',
    { $inc: { sequence: 1 } },
    { upsert: true, new: true, session },
  );
  const memberCode = `ND-${String(number.sequence).padStart(4, '0')}`;
  const userId = new mongoose.Types.ObjectId();
  const [member] = await Member.create(
    [
      {
        ...input,
        memberCode,
        userId,
        joinedOn: input.joinedOn || businessDate(),
      },
    ],
    { session },
  );
  await User.create(
    [
      {
        _id: userId,
        name: member.name,
        login: member.mobile,
        role: 'member',
        memberId: member._id,
        passwordHash,
      },
    ],
    { session },
  );
  await audit(actor, 'Added member', 'Member', member.id, memberCode, session);
  return member;
}

function parseMembers(csv) {
  let records;
  try {
    records = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 4000,
    });
  } catch {
    throw httpError(400, 'Check the CSV columns, quotes, and row lengths.');
  }
  const [headers, ...data] = records;
  const allowed = ['name', 'mobile', 'address', 'joinedOn', 'notes'];
  if (
    !headers?.includes('name') ||
    !headers.includes('mobile') ||
    headers.some((key) => !allowed.includes(key)) ||
    new Set(headers).size !== headers.length
  ) {
    throw httpError(
      400,
      'Use name,mobile with optional address,joinedOn,notes. Use each heading once.',
    );
  }
  if (!data.length || data.length > 200)
    throw httpError(400, 'Import 1 to 200 members at a time.');
  return data.map((cells, index) => {
    const item = Object.fromEntries(
      headers.flatMap((key, i) =>
        cells[i] || ['name', 'mobile'].includes(key) ? [[key, cells[i]]] : [],
      ),
    );
    const checked = importMember.safeParse(item);
    const errors = checked.success
      ? []
      : checked.error.issues.map(
          (issue) => `${issue.path.join('.')}: ${issue.message}`,
        );
    return {
      line: index + 2,
      ...(checked.success ? checked.data : item),
      errors,
    };
  });
}

async function previewMembers(csv, session = null) {
  const rows = parseMembers(csv);
  const phones = rows
    .filter((row) => !row.errors.length)
    .map((row) => row.mobile);
  const used = new Set(
    await User.distinct('login', { login: { $in: phones } }).session(session),
  );
  const counts = new Map();
  for (const phone of phones) counts.set(phone, (counts.get(phone) || 0) + 1);
  for (const row of rows) {
    if (used.has(row.mobile))
      row.errors.push('Mobile number is already in use.');
    if (counts.get(row.mobile) > 1)
      row.errors.push('Mobile number appears more than once in this file.');
  }
  return {
    rows,
    valid: rows.every((row) => !row.errors.length),
    total: rows.length,
  };
}

export function mountMembers(router) {
  router.get(
    '/members',
    authenticate,
    authorize('admin', 'staff'),
    route(async (req, res) => {
      const search = read(z.string().trim().max(100), req.query.search || '');
      const text = new RegExp(escapeSearch(search), 'i');
      const fields =
        req.user.role === 'staff'
          ? ['name', 'memberCode']
          : ['name', 'memberCode', 'mobile', 'address'];
      const filter = search
        ? { $or: fields.map((field) => ({ [field]: text })) }
        : {};
      const query = Member.find(filter).sort({ memberCode: 1 });
      if (req.user.role === 'staff') query.select(staffProjection);
      const [members, settings] = await Promise.all([
        query.lean(),
        getSettings(),
      ]);
      res.json(members.map((member) => memberView(member, settings)));
    }),
  );
  router.post(
    '/members/import/preview',
    ...admin,
    route(async (req, res) => {
      const { csv } = read(csvRequest, req.body);
      res.json(await previewMembers(csv));
    }),
  );
  router.post(
    '/members/import',
    ...admin,
    route(async (req, res) => {
      const { csv } = read(csvRequest, req.body);
      const members = await transaction(async (session) => {
        const { valid, rows } = await previewMembers(csv, session);
        if (!valid)
          throw httpError(
            400,
            'Please fix the errors in the preview before importing.',
          );
        const added = [];
        for (const { errors, line, ...input } of rows)
          added.push(await insertMember(input, req.user, session));
        return added;
      });
      res.status(201).json({ count: members.length, members });
    }),
  );
  router.post(
    '/members',
    ...admin,
    route(async (req, res) => {
      const { password, ...input } = read(newMember, req.body);
      const hash = password ? await bcrypt.hash(password, 12) : undefined;
      const member = await transaction((session) =>
        insertMember(input, req.user, session, hash),
      );
      res.status(201).json(memberView(member, await getSettings()));
    }),
  );
  router.get(
    '/members/:id',
    authenticate,
    route(async (req, res) => {
      const key = id(req.params.id);
      if (req.user.role === 'member' && key !== req.user.memberId)
        throw httpError(404, 'Member not found.');
      const query = Member.findById(key);
      if (req.user.role === 'staff') query.select(staffProjection);
      const [member, settings] = await Promise.all([
        query.lean(),
        getSettings(),
      ]);
      if (!member) throw httpError(404, 'Member not found.');
      res.json(memberView(member, settings));
    }),
  );
  router.patch(
    '/members/:id',
    ...admin,
    route(async (req, res) => {
      const key = id(req.params.id);
      const updates = read(editMember, req.body);
      const member = await transaction(async (session) => {
        const record = await Member.findById(key).session(session);
        if (!record) throw httpError(404, 'Member not found.');
        if (
          record.lastMilkDate &&
          updates.joinedOn &&
          updates.joinedOn > record.joinedOn
        )
          throw httpError(
            409,
            'A member with milk records can only move their joining date earlier.',
          );
        const changedLogin = updates.mobile && record.mobile !== updates.mobile;
        record.set(updates);
        await record.save({ session });
        const userChanges = {
          $set: { login: record.mobile, name: record.name },
        };
        if (changedLogin)
          Object.assign(userChanges, {
            $inc: { sessionVersion: 1 },
            $unset: { resetHash: '', resetExpiresAt: '' },
          });
        await User.updateOne({ _id: record.userId }, userChanges, { session });
        await audit(
          req.user,
          'Updated member',
          'Member',
          record.id,
          `${record.memberCode} · ${Object.keys(updates).join(', ')}`,
          session,
        );
        return record;
      });
      res.json(memberView(member, await getSettings()));
    }),
  );

  router.get(
    '/profile',
    authenticate,
    route(async (req, res) => {
      const member = req.user.memberId
        ? await Member.findById(req.user.memberId).lean()
        : null;
      res.json({
        user: req.user,
        member: member ? memberView(member, await getSettings()) : null,
      });
    }),
  );
}
