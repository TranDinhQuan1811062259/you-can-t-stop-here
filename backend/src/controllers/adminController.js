import mongoose from 'mongoose';
import crypto from 'crypto';
import User from '../models/User.js';
import AdminAuditLog from '../models/AdminAuditLog.js';
import PasswordRecoveryRequest from '../models/PasswordRecoveryRequest.js';
import { ensureDbConnected, checkDbReady } from '../config/db.js';
import { extractTelemetry } from '../utils/telemetryHelper.js';
import { sendSuccess, sendError } from '../utils/apiResponse.js';
import { hashPassword } from '../utils/hash.js';
import {
  isValidEmail,
  normalizeEmail,
  generateTemporaryPassword,
  hashVerifyToken,
} from '../utils/identifier-helper.js';
import {
  sendRecoveryQuestionsEmail,
  sendTemporaryPasswordEmail,
} from '../services/mailer.js';

const VALID_ROLES = ['user', 'moderator', 'admin'];
const VALID_STATUSES = ['active', 'banned'];
const USER_PROJECTION = '_id name email role status createdAt avatar';

/**
 * Escapes special regex metacharacters to prevent ReDoS on MongoDB queries.
 */
const escapeRegex = (str) => String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Normalizes a lean MongoDB user document into a clean projection for admin responses.
 */
const sanitizeAdminUserRow = (u) => ({
  _id: u._id,
  name: u.name || 'Thành viên',
  email: u.email || '',
  role: VALID_ROLES.includes(u.role) ? u.role : 'user',
  status: u.status === 'banned' ? 'banned' : 'active',
  createdAt: u.createdAt,
  avatar: u.avatar || '',
});

/**
 * Checks whether the acting user matches the target account by ID or normalized email.
 */
const isSameAccount = (reqUser, targetUser) => {
  if (!reqUser || !targetUser) return false;
  if (reqUser._id && targetUser._id && String(targetUser._id) === String(reqUser._id)) {
    return true;
  }
  if (reqUser.email && targetUser.email) {
    return String(targetUser.email).toLowerCase().trim() === String(reqUser.email).toLowerCase().trim();
  }
  return false;
};

/**
 * GET /api/admin/users
 * Queries MongoDB directly for paginated accounts with search, role, and status filters.
 */
export const getUsers = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, {
        message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng. Không thể truy xuất danh sách tài khoản.',
        status: 503,
      });
    }

    const rawSearch = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    const rawRole = typeof req.query.role === 'string' ? req.query.role.trim().toLowerCase() : 'all';
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const filterConditions = [];

    if (rawSearch) {
      const safeRegex = new RegExp(escapeRegex(rawSearch), 'i');
      filterConditions.push({
        $or: [{ name: safeRegex }, { email: safeRegex }],
      });
    }

    if (rawRole && rawRole !== 'all') {
      if (rawRole === 'staff') {
        filterConditions.push({ role: { $in: ['admin', 'moderator'] } });
      } else if (VALID_ROLES.includes(rawRole)) {
        filterConditions.push({ role: rawRole });
      } else {
        return sendError(res, {
          message: 'Bộ lọc vai trò không hợp lệ.',
          status: 400,
        });
      }
    }

    if (rawStatus && rawStatus !== 'all') {
      if (!VALID_STATUSES.includes(rawStatus)) {
        return sendError(res, {
          message: 'Bộ lọc trạng thái không hợp lệ.',
          status: 400,
        });
      }
      if (rawStatus === 'banned') {
        filterConditions.push({ status: 'banned' });
      } else {
        filterConditions.push({ status: { $ne: 'banned' } });
      }
    }

    const mongoQuery = filterConditions.length > 0 ? { $and: filterConditions } : {};

    const [users, filteredTotal, totalUsers, adminCount, moderatorCount, bannedCount] = await Promise.all([
      User.find(mongoQuery)
        .select(USER_PROJECTION)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(mongoQuery),
      User.countDocuments({}),
      User.countDocuments({ role: 'admin' }),
      User.countDocuments({ role: 'moderator' }),
      User.countDocuments({ status: 'banned' }),
    ]);

    return sendSuccess(res, {
      message: 'Tải danh sách tài khoản từ MongoDB thành công',
      data: {
        users: users.map(sanitizeAdminUserRow),
        pagination: {
          page,
          limit,
          total: filteredTotal,
          totalPages: Math.max(1, Math.ceil(filteredTotal / limit)),
        },
        stats: {
          total: totalUsers,
          admin: adminCount,
          moderator: moderatorCount,
          banned: bannedCount,
          active: Math.max(0, totalUsers - bannedCount),
        },
      },
    });
  } catch (error) {
    console.error('[Admin Get Users Error]:', error);
    return sendError(res, {
      message: 'Không thể truy xuất danh sách tài khoản từ cơ sở dữ liệu.',
      status: 500,
    });
  }
};

/**
 * PATCH /api/admin/users/:id/role
 * Updates a user's RBAC role directly in MongoDB with anti-self-demote and audit logging.
 */
export const updateUserRole = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, {
        message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng. Không thể cập nhật quyền.',
        status: 503,
      });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, {
        message: 'ID tài khoản không hợp lệ.',
        status: 400,
      });
    }

    const nextRole = typeof req.body?.role === 'string' ? req.body.role.trim().toLowerCase() : '';
    if (!VALID_ROLES.includes(nextRole)) {
      return sendError(res, {
        message: 'Vai trò không hợp lệ. Chỉ chấp nhận: user, moderator, admin.',
        status: 400,
      });
    }

    const targetUser = await User.findById(id).select(USER_PROJECTION);
    if (!targetUser) {
      return sendError(res, {
        message: 'Không tìm thấy tài khoản mục tiêu trong cơ sở dữ liệu.',
        status: 404,
      });
    }

    const previousRole = VALID_ROLES.includes(targetUser.role) ? targetUser.role : 'user';
    const isSelf = isSameAccount(req.user, targetUser);

    // Chống tự hạ quyền chính mình
    if (isSelf && nextRole !== previousRole) {
      return sendError(res, {
        message: 'Không thể tự thay đổi hoặc hạ quyền Quản Trị Viên của chính mình!',
        status: 403,
        code: 'ANTI_SELF_DEMOTE',
      });
    }

    if (previousRole === nextRole) {
      return sendSuccess(res, {
        message: `Tài khoản này đã có vai trò ${nextRole}.`,
        data: { user: sanitizeAdminUserRow(targetUser) },
      });
    }

    // Chống hạ quyền Quản Trị Viên hoạt động cuối cùng trong hệ thống
    if (previousRole === 'admin' && nextRole !== 'admin') {
      const remainingAdmins = await User.countDocuments({
        _id: { $ne: targetUser._id },
        role: 'admin',
        status: { $ne: 'banned' },
      });

      if (remainingAdmins === 0) {
        return sendError(res, {
          message: 'Không thể hạ quyền Quản Trị Viên hoạt động cuối cùng của hệ thống!',
          status: 400,
          code: 'LAST_ADMIN_PROTECTED',
        });
      }
    }

    // Cập nhật vai trò và thu hồi token cũ (tăng tokenVersion) để hiệu lực ngay lập tức
    const updatedUser = await User.findByIdAndUpdate(
      id,
      {
        $set: { role: nextRole },
        $inc: { tokenVersion: 1 },
      },
      { new: true }
    )
      .select(USER_PROJECTION)
      .lean();

    const telemetry = extractTelemetry(req);
    try {
      await AdminAuditLog.create({
        action: 'ROLE_UPDATED',
        email: updatedUser.email,
        ip: telemetry.ip,
        location: telemetry.location,
        userAgent: telemetry.userAgent,
        timeVn: telemetry.timeVn,
        details: {
          targetUserId: String(updatedUser._id),
          targetName: updatedUser.name,
          previousRole,
          newRole: nextRole,
          actorEmail: req.user?.email || '',
        },
      });
    } catch (auditErr) {
      console.error('[Admin Audit ROLE_UPDATED Error]:', auditErr.message);
    }

    return sendSuccess(res, {
      message: `Đã cập nhật vai trò của ${updatedUser.email} thành ${nextRole.toUpperCase()}`,
      data: { user: sanitizeAdminUserRow(updatedUser) },
    });
  } catch (error) {
    console.error('[Admin Update Role Error]:', error);
    return sendError(res, {
      message: 'Không thể cập nhật vai trò người dùng.',
      status: 500,
    });
  }
};

/**
 * PATCH /api/admin/users/:id/status
 * Locks (banned) or unlocks (active) a user account directly in MongoDB with audit logging.
 */
export const updateUserStatus = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, {
        message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng. Không thể cập nhật trạng thái tài khoản.',
        status: 503,
      });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, {
        message: 'ID tài khoản không hợp lệ.',
        status: 400,
      });
    }

    const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
    if (!VALID_STATUSES.includes(nextStatus)) {
      return sendError(res, {
        message: 'Trạng thái không hợp lệ. Chỉ chấp nhận: active hoặc banned.',
        status: 400,
      });
    }

    const targetUser = await User.findById(id).select(USER_PROJECTION);
    if (!targetUser) {
      return sendError(res, {
        message: 'Không tìm thấy tài khoản mục tiêu trong cơ sở dữ liệu.',
        status: 404,
      });
    }

    const isSelf = isSameAccount(req.user, targetUser);
    if (isSelf && nextStatus === 'banned') {
      return sendError(res, {
        message: 'Không thể tự khóa tài khoản của chính mình!',
        status: 403,
        code: 'ANTI_SELF_BAN',
      });
    }

    if (targetUser.role === 'admin' && nextStatus === 'banned') {
      return sendError(res, {
        message: 'Không thể khóa tài khoản Quản Trị Viên khác!',
        status: 403,
        code: 'ADMIN_PROTECTED',
      });
    }

    const previousStatus = targetUser.status === 'banned' ? 'banned' : 'active';
    if (previousStatus === nextStatus) {
      return sendSuccess(res, {
        message:
          nextStatus === 'banned'
            ? 'Tài khoản này hiện đã ở trạng thái bị khóa.'
            : 'Tài khoản này hiện đang hoạt động bình thường.',
        data: { user: sanitizeAdminUserRow(targetUser) },
      });
    }

    const updateOps =
      nextStatus === 'banned'
        ? { $set: { status: 'banned' }, $inc: { tokenVersion: 1 } }
        : { $set: { status: 'active' } };

    const updatedUser = await User.findByIdAndUpdate(id, updateOps, { new: true })
      .select(USER_PROJECTION)
      .lean();

    const auditAction = nextStatus === 'banned' ? 'USER_BANNED' : 'USER_UNBANNED';
    const telemetry = extractTelemetry(req);
    try {
      await AdminAuditLog.create({
        action: auditAction,
        email: updatedUser.email,
        ip: telemetry.ip,
        location: telemetry.location,
        userAgent: telemetry.userAgent,
        timeVn: telemetry.timeVn,
        details: {
          targetUserId: String(updatedUser._id),
          targetName: updatedUser.name,
          targetRole: updatedUser.role,
          previousStatus,
          newStatus: nextStatus,
          actorEmail: req.user?.email || '',
        },
      });
    } catch (auditErr) {
      console.error(`[Admin Audit ${auditAction} Error]:`, auditErr.message);
    }

    return sendSuccess(res, {
      message:
        nextStatus === 'banned'
          ? `Đã khóa tài khoản ${updatedUser.email} thành công.`
          : `Đã mở khóa tài khoản ${updatedUser.email} thành công.`,
      data: { user: sanitizeAdminUserRow(updatedUser) },
    });
  } catch (error) {
    console.error('[Admin Update Status Error]:', error);
    return sendError(res, {
      message: 'Không thể cập nhật trạng thái tài khoản.',
      status: 500,
    });
  }
};

const sanitizeRecoveryRequestRow = (doc) => {
  const userObj = doc.userId && typeof doc.userId === 'object' ? doc.userId : null;
  return {
    _id: doc._id,
    identifier: doc.identifier,
    email: doc.email || userObj?.email || '',
    user: userObj
      ? {
          _id: userObj._id,
          name: userObj.name || 'Thành viên',
          email: userObj.email || '',
          phone: userObj.phone || '',
          role: userObj.role || 'user',
          status: userObj.status === 'banned' ? 'banned' : 'active',
          avatar: userObj.avatar || '',
        }
      : null,
    note: doc.note || '',
    securityCheckStatus: doc.securityCheckStatus || 'not_set',
    status: doc.status || 'pending',
    adminQuestions: Array.isArray(doc.adminQuestions)
      ? doc.adminQuestions.map((q) => ({ question: q.question, answer: q.answer || '' }))
      : [],
    hasActiveVerifyToken: Boolean(doc.verifyTokenHash && doc.verifyTokenExpires && new Date(doc.verifyTokenExpires) > new Date()),
    verifyTokenExpires: doc.verifyTokenExpires || null,
    createdAt: doc.createdAt,
    resolvedAt: doc.resolvedAt || null,
    resolvedByEmail: doc.resolvedByEmail || '',
  };
};

/**
 * GET /api/admin/recovery-requests
 * Lấy danh sách yêu cầu khôi phục mật khẩu từ MongoDB
 */
export const getRecoveryRequests = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, {
        message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng.',
        status: 503,
      });
    }

    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : 'all';
    const allowedStatuses = ['auto_resolved', 'pending', 'question_sent', 'answered', 'resolved', 'rejected'];
    const query = rawStatus !== 'all' && allowedStatuses.includes(rawStatus) ? { status: rawStatus } : {};

    const [requests, total, pending, questionSent, answered, autoResolved, resolved, rejected] = await Promise.all([
      PasswordRecoveryRequest.find(query)
        .select('-verifyTokenHash')
        .populate('userId', '_id name email phone role status avatar')
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      PasswordRecoveryRequest.countDocuments({}),
      PasswordRecoveryRequest.countDocuments({ status: 'pending' }),
      PasswordRecoveryRequest.countDocuments({ status: 'question_sent' }),
      PasswordRecoveryRequest.countDocuments({ status: 'answered' }),
      PasswordRecoveryRequest.countDocuments({ status: 'auto_resolved' }),
      PasswordRecoveryRequest.countDocuments({ status: 'resolved' }),
      PasswordRecoveryRequest.countDocuments({ status: 'rejected' }),
    ]);

    return sendSuccess(res, {
      message: 'Tải danh sách yêu cầu khôi phục thành công.',
      data: {
        requests: requests.map(sanitizeRecoveryRequestRow),
        stats: {
          total,
          pending,
          question_sent: questionSent,
          answered,
          auto_resolved: autoResolved,
          resolved,
          rejected,
          needsAttention: pending + answered,
        },
      },
    });
  } catch (error) {
    console.error('[Admin Get Recovery Requests Error]:', error);
    return sendError(res, {
      message: 'Không thể tải danh sách yêu cầu khôi phục.',
      status: 500,
    });
  }
};

/**
 * POST /api/admin/recovery-requests/:id/questions
 * Admin tự thêm 1-3 câu hỏi mở & gửi Email kèm link trả lời trực tiếp (/recovery-verify/:token)
 */
export const sendRecoveryQuestions = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, { message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng.', status: 503 });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, { message: 'ID yêu cầu không hợp lệ.', status: 400 });
    }

    const rawQuestions = Array.isArray(req.body?.questions) ? req.body.questions : [];
    const cleanQuestions = rawQuestions
      .map((q) => String(q || '').trim())
      .filter(Boolean);

    if (cleanQuestions.length < 1 || cleanQuestions.length > 3) {
      return sendError(res, {
        message: 'Vui lòng nhập từ 1 đến 3 câu hỏi mở xác minh.',
        status: 400,
      });
    }

    for (let i = 0; i < cleanQuestions.length; i += 1) {
      if (cleanQuestions[i].length < 5 || cleanQuestions[i].length > 300) {
        return sendError(res, {
          message: `Câu hỏi số ${i + 1} phải có độ dài từ 5 đến 300 ký tự.`,
          status: 400,
        });
      }
    }

    const recReq = await PasswordRecoveryRequest.findById(id).populate('userId', '_id name email phone role status avatar');
    if (!recReq) {
      return sendError(res, { message: 'Không tìm thấy yêu cầu khôi phục.', status: 404 });
    }

    if (['resolved', 'auto_resolved', 'rejected'].includes(recReq.status)) {
      return sendError(res, {
        message: 'Yêu cầu này đã được đóng trước đó.',
        status: 400,
      });
    }

    const rawContactEmail = normalizeEmail(req.body?.contactEmail || '');
    const targetEmail =
      (rawContactEmail && isValidEmail(rawContactEmail) ? rawContactEmail : '') ||
      normalizeEmail(recReq.email || '') ||
      normalizeEmail(recReq.userId?.email || '');

    if (!targetEmail || !isValidEmail(targetEmail)) {
      return sendError(res, {
        message: 'Tài khoản hoặc yêu cầu này chưa có địa chỉ Email hợp lệ để gửi link câu hỏi xác minh.',
        status: 400,
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashVerifyToken(rawToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    const clientBaseUrl = (
      process.env.CLIENT_URL ||
      req.headers.origin ||
      'https://you-cant-stop-here.vercel.app'
    )
      .split(',')[0]
      .trim()
      .replace(/\/$/, '');
    const verifyUrl = `${clientBaseUrl}/recovery-verify/${rawToken}`;

    try {
      await sendRecoveryQuestionsEmail({
        toEmail: targetEmail,
        userName: recReq.userId?.name || recReq.identifier,
        questions: cleanQuestions,
        verifyUrl,
      });
    } catch (mailErr) {
      return sendError(res, {
        message: mailErr?.message || 'Không thể gửi Email câu hỏi xác minh qua Brevo/SMTP.',
        status: 503,
      });
    }

    recReq.email = targetEmail;
    recReq.adminQuestions = cleanQuestions.map((q) => ({ question: q, answer: '' }));
    recReq.verifyTokenHash = tokenHash;
    recReq.verifyTokenExpires = expiresAt;
    recReq.status = 'question_sent';
    await recReq.save();

    const telemetry = extractTelemetry(req);
    await AdminAuditLog.create({
      action: 'RECOVERY_QUESTIONS_SENT',
      email: targetEmail,
      ip: telemetry.ip,
      location: telemetry.location,
      userAgent: telemetry.userAgent,
      timeVn: telemetry.timeVn,
      details: {
        requestId: String(recReq._id),
        questionsCount: cleanQuestions.length,
        actorEmail: req.user?.email || '',
      },
    }).catch(() => {});

    return sendSuccess(res, {
      message: `Đã gửi ${cleanQuestions.length} câu hỏi xác minh kèm liên kết trả lời 1 lần qua Email (${targetEmail}).`,
      data: {
        request: sanitizeRecoveryRequestRow(recReq.toObject()),
      },
    });
  } catch (error) {
    console.error('[Admin Send Recovery Questions Error]:', error);
    return sendError(res, {
      message: error.message || 'Không thể gửi câu hỏi xác minh.',
      status: 500,
    });
  }
};

/**
 * POST /api/admin/recovery-requests/:id/reset
 * Admin duyệt cấp mật khẩu tạm ngẫu nhiên 8 ký tự (hoặc tự nhập >= 6 ký tự), gửi về Email qua Brevo
 */
export const approveAndResetRecoveryRequest = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, { message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng.', status: 503 });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, { message: 'ID yêu cầu không hợp lệ.', status: 400 });
    }

    const customPassword = typeof req.body?.customPassword === 'string' ? req.body.customPassword.trim() : '';
    if (customPassword && (customPassword.length < 6 || customPassword.length > 128)) {
      return sendError(res, {
        message: 'Mật khẩu tự nhập phải có từ 6 đến 128 ký tự.',
        status: 400,
      });
    }

    const recReq = await PasswordRecoveryRequest.findById(id);
    if (!recReq) {
      return sendError(res, { message: 'Không tìm thấy yêu cầu khôi phục.', status: 404 });
    }

    if (['resolved', 'auto_resolved'].includes(recReq.status)) {
      return sendError(res, { message: 'Yêu cầu này đã được duyệt cấp mật khẩu trước đó.', status: 400 });
    }

    let targetUser = recReq.userId ? await User.findById(recReq.userId) : null;
    if (!targetUser && recReq.email) {
      targetUser = await User.findOne({ email: recReq.email.toLowerCase().trim() });
    }
    if (!targetUser) {
      return sendError(res, { message: 'Không tìm thấy tài khoản người dùng tương ứng trong MongoDB.', status: 404 });
    }

    const rawBodyEmail = normalizeEmail(req.body?.contactEmail || '');
    const targetEmail =
      (rawBodyEmail && isValidEmail(rawBodyEmail) ? rawBodyEmail : '') ||
      normalizeEmail(targetUser.email || '') ||
      normalizeEmail(recReq.email || '');

    if (!targetEmail || !isValidEmail(targetEmail)) {
      return sendError(res, {
        message: 'Không tìm thấy Email nhận mật khẩu tạm thời. Vui lòng bổ sung Email liên hệ hợp lệ.',
        status: 400,
      });
    }

    const tempPassword = customPassword || generateTemporaryPassword(8);

    try {
      await sendTemporaryPasswordEmail({
        toEmail: targetEmail,
        userName: targetUser.name,
        tempPassword,
        isAutoApproved: false,
      });
    } catch (mailErr) {
      return sendError(res, {
        message: mailErr?.message || 'Không thể gửi Email chứa mật khẩu tạm lúc này.',
        status: 503,
      });
    }

    targetUser.password = await hashPassword(tempPassword);
    targetUser.mustChangePassword = true;
    targetUser.isVerified = true;
    targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1;
    targetUser.otpHash = undefined;
    targetUser.otpExpires = undefined;
    targetUser.otpAttempts = 0;
    targetUser.otpPurpose = undefined;
    await targetUser.save();

    recReq.email = targetEmail;
    recReq.status = 'resolved';
    recReq.resolvedAt = new Date();
    recReq.resolvedByEmail = req.user?.email || '';
    recReq.verifyTokenHash = undefined;
    recReq.verifyTokenExpires = null;
    await recReq.save();

    const populated = await PasswordRecoveryRequest.findById(recReq._id)
      .select('-verifyTokenHash')
      .populate('userId', '_id name email phone role status avatar')
      .lean();

    const telemetry = extractTelemetry(req);
    await AdminAuditLog.create({
      action: 'ADMIN_PASSWORD_RESET',
      email: targetEmail,
      ip: telemetry.ip,
      location: telemetry.location,
      userAgent: telemetry.userAgent,
      timeVn: telemetry.timeVn,
      details: {
        requestId: String(recReq._id),
        targetUserId: String(targetUser._id),
        actorEmail: req.user?.email || '',
        mode: customPassword ? 'custom' : 'auto_generated',
      },
    }).catch(() => {});

    return sendSuccess(res, {
      message: `Đã phê duyệt khôi phục và gửi mật khẩu tạm tới Email (${targetEmail}).`,
      data: {
        request: sanitizeRecoveryRequestRow(populated),
      },
    });
  } catch (error) {
    console.error('[Admin Reset Recovery Error]:', error);
    return sendError(res, {
      message: error.message || 'Không thể cấp lại mật khẩu.',
      status: 500,
    });
  }
};

/**
 * POST /api/admin/recovery-requests/:id/reject
 * Admin từ chối yêu cầu khôi phục mật khẩu
 */
export const rejectRecoveryRequest = async (req, res) => {
  try {
    await ensureDbConnected().catch(() => false);
    if (!checkDbReady()) {
      return sendError(res, { message: 'Cơ sở dữ liệu MongoDB chưa sẵn sàng.', status: 503 });
    }

    const { id } = req.params;
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return sendError(res, { message: 'ID yêu cầu không hợp lệ.', status: 400 });
    }

    const recReq = await PasswordRecoveryRequest.findById(id).populate('userId', '_id name email phone role status avatar');
    if (!recReq) {
      return sendError(res, { message: 'Không tìm thấy yêu cầu khôi phục.', status: 404 });
    }

    if (['resolved', 'auto_resolved', 'rejected'].includes(recReq.status)) {
      return sendError(res, { message: 'Yêu cầu này đã được xử lý trước đó.', status: 400 });
    }

    recReq.status = 'rejected';
    recReq.resolvedAt = new Date();
    recReq.resolvedByEmail = req.user?.email || '';
    recReq.verifyTokenHash = undefined;
    recReq.verifyTokenExpires = null;
    await recReq.save();

    const telemetry = extractTelemetry(req);
    await AdminAuditLog.create({
      action: 'RECOVERY_REJECTED',
      email: recReq.email || recReq.identifier,
      ip: telemetry.ip,
      location: telemetry.location,
      userAgent: telemetry.userAgent,
      timeVn: telemetry.timeVn,
      details: {
        requestId: String(recReq._id),
        actorEmail: req.user?.email || '',
        reason: String(req.body?.reason || '').trim().slice(0, 300),
      },
    }).catch(() => {});

    return sendSuccess(res, {
      message: 'Đã từ chối yêu cầu khôi phục mật khẩu.',
      data: {
        request: sanitizeRecoveryRequestRow(recReq.toObject()),
      },
    });
  } catch (error) {
    console.error('[Admin Reject Recovery Error]:', error);
    return sendError(res, {
      message: error.message || 'Không thể từ chối yêu cầu.',
      status: 500,
    });
  }
};
