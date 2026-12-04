import TimeCapsule from '../models/TimeCapsule.js';
import { loadStore, saveStore } from '../utils/persistentStore.js';
import { sendSuccess, sendError } from '../utils/apiResponse.js';
import { checkDbReady } from '../config/db.js';
import {
  sendTimeCapsuleConfirmationEmail,
  sendTimeCapsuleUnlockedEmail,
} from '../services/emailService.js';

// Gợi ý demo ban đầu nếu chưa có thư
const DEFAULT_CAPSULES = [
  {
    _id: 'capsule_welcome_demo',
    title: 'Gửi Tôi Của Một Ngày Nào Đó...',
    content:
      'Chào bạn! Khi bạn đọc được những dòng này, có thể những khó khăn của ngày hôm nay đã ở lại phía sau. Dù kết quả có thế nào, hãy nhớ rằng bạn đã luôn nỗ lực hết mình. Đừng quên mỉm cười và tự thưởng cho mình một tách trà ấm nhé! 🌿✨',
    creatorName: 'Tôi của ngày hôm qua',
    creatorAvatar: '',
    mood: 'hopeful',
    envelopeColor: 'amber',
    musicTheme: 'piano',
    unlockDate: new Date(Date.now() - 1000).toISOString(), // Đã mở khóa sẵn để người dùng trải nghiệm ngay
    isOpened: false,
    openedAt: null,
    createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
  },
];

const getStoreCapsules = () => {
  const store = loadStore();
  if (!store.timeCapsules || !Array.isArray(store.timeCapsules)) {
    store.timeCapsules = [...DEFAULT_CAPSULES];
    saveStore(store);
  }
  return store.timeCapsules;
};

const saveStoreCapsules = (capsules) => {
  const store = loadStore();
  store.timeCapsules = capsules;
  saveStore(store);
};

const isCapsuleOwnerOrAdmin = (targetCapsule, req) => {
  if (!targetCapsule) return false;
  if (String(targetCapsule._id) === 'capsule_welcome_demo') return true;
  if (req.user?.role === 'admin') return true;

  const currentUserId = req.user?._id ? String(req.user._id) : '';
  const guestId = String(req.headers['x-guest-id'] || req.query.guestId || req.body?.guestId || '').trim();

  const capsuleUserId = targetCapsule.user
    ? String(targetCapsule.user._id || targetCapsule.user)
    : targetCapsule.userId
    ? String(targetCapsule.userId)
    : '';
  const capsuleGuestId = String(targetCapsule.guestId || '').trim();

  if (currentUserId && capsuleUserId && currentUserId === capsuleUserId) {
    return true;
  }
  if (guestId && capsuleGuestId && guestId === capsuleGuestId) {
    return true;
  }
  return false;
};

const sanitizeCapsuleForResponse = (cap, canOpen) => {
  if (!cap) return null;
  const isOpened = Boolean(cap.isOpened);
  return {
    _id: cap._id,
    userId: cap.user ? String(cap.user._id || cap.user) : cap.userId || null,
    creatorName: cap.creatorName || 'Tôi của quá khứ',
    creatorAvatar: cap.creatorAvatar || '',
    title: cap.title || '',
    content: canOpen || isOpened ? cap.content : null,
    mood: cap.mood || 'hopeful',
    envelopeColor: cap.envelopeColor || 'amber',
    paperType: cap.paperType || 'kraft',
    stampType: cap.stampType || 'dandelion',
    waxColor: cap.waxColor || 'royal_red',
    musicTheme: cap.musicTheme || 'piano',
    unlockDate: cap.unlockDate,
    isOpened,
    openedAt: cap.openedAt || null,
    canOpen: Boolean(canOpen),
    isLocked: !canOpen && !isOpened,
    hasNotifyEmail: Boolean(cap.notifyEmail),
    createdAt: cap.createdAt,
  };
};

export const timeCapsuleController = {
  // Lấy danh sách hộp thời gian của tôi (dựa trên user id hoặc guestId)
  getMyCapsules: async (req, res) => {
    try {
      const userId = req.user?._id;
      const guestId = req.headers['x-guest-id'] || req.query.guestId;

      const isMongo = checkDbReady();
      let capsules = [];

      if (isMongo) {
        const query = userId
          ? { $or: [{ user: userId }, { guestId: guestId || 'NONE' }] }
          : { guestId: guestId || 'NONE' };
        capsules = await TimeCapsule.find(query).sort({ createdAt: -1 }).lean();
      }

      if (!capsules || capsules.length === 0) {
        const local = getStoreCapsules();
        capsules = local.filter((c) => {
          if (c._id === 'capsule_welcome_demo') return true; // Luôn hiển thị thư chào mừng
          if (userId && c.userId && String(c.userId) === String(userId)) return true;
          if (guestId && c.guestId === guestId) return true;
          return false;
        });
      }

      // Ẩn nội dung nếu chiếc hộp chưa đến ngày mở khóa (giữ bí mật)
      const now = new Date();
      let hasLocalStoreUpdate = false;
      const sanitized = capsules.map((cap) => {
        const unlock = new Date(cap.unlockDate);
        const canOpen = now >= unlock;

        // Tự động gửi email thông báo khi chiếc hộp tới hạn mở khóa
        if (canOpen && cap.notifyEmail && !cap.isEmailSent) {
          sendTimeCapsuleUnlockedEmail({
            toEmail: cap.notifyEmail,
            title: cap.title,
            content: cap.content,
            creatorName: cap.creatorName,
            unlockDate: cap.unlockDate,
          }).catch((e) => console.warn('[TimeCapsule] Lỗi gửi email mở khóa:', e.message));

          cap.isEmailSent = true;
          cap.emailSentAt = now;

          if (isMongo && cap._id && cap._id !== 'capsule_welcome_demo') {
            TimeCapsule.updateOne({ _id: cap._id }, { $set: { isEmailSent: true, emailSentAt: now } }).catch(() => {});
          } else {
            hasLocalStoreUpdate = true;
          }
        }

        return sanitizeCapsuleForResponse(cap, canOpen);
      });

      if (hasLocalStoreUpdate) {
        saveStoreCapsules(capsules);
      }

      return sendSuccess(res, {
        data: sanitized,
        message: 'Lấy danh sách hộp thời gian thành công',
      });
    } catch (err) {
      console.error('Lỗi getMyCapsules:', err);
      return sendError(res, { message: 'Không thể tải danh sách hộp thời gian', status: 500 });
    }
  },

  // Tạo chiếc hộp thời gian mới
  createCapsule: async (req, res) => {
    try {
      const { title, content, unlockDate, mood, envelopeColor, paperType, stampType, waxColor, musicTheme, creatorName, notifyEmail } = req.body;
      const userId = req.user?._id;
      const guestId = req.headers['x-guest-id'] || req.body.guestId || `guest_${Date.now()}`;

      if (!title || !content || !unlockDate) {
        return sendError(res, { message: 'Vui lòng điền tiêu đề, nội dung và thời gian mở khóa', status: 400 });
      }

      const unlockTime = new Date(unlockDate);
      if (isNaN(unlockTime.getTime())) {
        return sendError(res, { message: 'Thời gian mở khóa không hợp lệ', status: 400 });
      }

      const cleanEmail = (notifyEmail || req.user?.email || '').trim().toLowerCase();

      const capsuleData = {
        title: title.trim(),
        content: content.trim(),
        unlockDate: unlockTime,
        mood: mood || 'hopeful',
        envelopeColor: envelopeColor || 'amber',
        paperType: paperType || 'kraft',
        stampType: stampType || 'dandelion',
        waxColor: waxColor || 'royal_red',
        musicTheme: musicTheme || 'piano',
        creatorName: creatorName || req.user?.name || 'Tôi của quá khứ',
        creatorAvatar: req.user?.avatar || '',
        user: userId || null,
        guestId: guestId,
        isOpened: false,
        openedAt: null,
        notifyEmail: cleanEmail,
        isEmailSent: false,
        emailSentAt: null,
      };

      const isMongo = checkDbReady();
      let created = null;

      if (isMongo) {
        created = await TimeCapsule.create(capsuleData);
      }

      // Lưu dự phòng vào db_store.json
      const local = getStoreCapsules();
      const localRecord = {
        _id: created ? created._id.toString() : `cap_${Date.now()}`,
        userId: userId ? String(userId) : null,
        ...capsuleData,
        unlockDate: unlockTime.toISOString(),
        createdAt: new Date().toISOString(),
      };
      local.unshift(localRecord);
      saveStoreCapsules(local);

      // Gửi email xác nhận niêm phong nếu người dùng nhập email hợp lệ
      if (cleanEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        sendTimeCapsuleConfirmationEmail({
          toEmail: cleanEmail,
          title: capsuleData.title,
          content: capsuleData.content,
          unlockDate: unlockTime,
          creatorName: capsuleData.creatorName,
          mood: capsuleData.mood,
          envelopeColor: capsuleData.envelopeColor,
        }).catch((err) => console.warn('[TimeCapsule] Gửi email xác nhận thất bại:', err.message));
      }

      const createdObj = created?.toObject ? created.toObject() : created || localRecord;
      return sendSuccess(res, {
        data: sanitizeCapsuleForResponse(createdObj, now >= unlockTime),
        message: '✨ Chiếc hộp thời gian đã được khóa kín và cất giữ an toàn!',
        status: 201,
      });
    } catch (err) {
      console.error('Lỗi createCapsule:', err);
      return sendError(res, { message: 'Không thể lưu hộp thời gian lúc này', status: 500 });
    }
  },

  // Mở khóa thư
  openCapsule: async (req, res) => {
    try {
      const { id } = req.params;
      const isMongo = checkDbReady();
      const now = new Date();

      let target = null;
      if (isMongo) {
        target = await TimeCapsule.findById(id);
      }

      if (!target) {
        const local = getStoreCapsules();
        target = local.find((c) => String(c._id) === String(id));
      }

      if (!target) {
        return sendError(res, 'Không tìm thấy hộp thời gian', 404);
      }

      if (!isCapsuleOwnerOrAdmin(target, req)) {
        return sendError(res, {
          message: 'Bạn không có quyền mở chiếc hộp thời gian riêng tư này.',
          status: 403,
        });
      }

      const unlock = new Date(target.unlockDate);
      if (now < unlock && !target.isOpened) {
        const diffMs = unlock.getTime() - now.getTime();
        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
        return sendError(
          res,
          `🔒 Chiếc hộp này vẫn đang bị khóa kín! Hãy quay lại sau ${diffDays} ngày nữa nhé.`,
          403
        );
      }

      // Cập nhật trạng thái đã mở
      if (isMongo && target.save) {
        target.isOpened = true;
        target.openedAt = now;
        if (target.notifyEmail && !target.isEmailSent) {
          target.isEmailSent = true;
          target.emailSentAt = now;
        }
        await target.save();
      }

      // Gửi email nội dung thư nếu chưa gửi
      if (target.notifyEmail && !target.isEmailSent) {
        sendTimeCapsuleUnlockedEmail({
          toEmail: target.notifyEmail,
          title: target.title,
          content: target.content,
          creatorName: target.creatorName,
          unlockDate: target.unlockDate,
        }).catch((e) => console.warn('[TimeCapsule] Lỗi gửi email mở khóa:', e.message));
      }

      const local = getStoreCapsules();
      const idx = local.findIndex((c) => String(c._id) === String(id));
      if (idx !== -1) {
        local[idx].isOpened = true;
        local[idx].openedAt = now.toISOString();
        if (local[idx].notifyEmail && !local[idx].isEmailSent) {
          local[idx].isEmailSent = true;
          local[idx].emailSentAt = now.toISOString();
        }
        saveStoreCapsules(local);
      }

      const result = target.toObject ? target.toObject() : target;
      return sendSuccess(res, {
        data: sanitizeCapsuleForResponse({ ...result, isOpened: true, openedAt: now }, true),
        message: '🎉 Đã mở khóa bức thư từ quá khứ!',
      });
    } catch (err) {
      console.error('Lỗi openCapsule:', err);
      return sendError(res, { message: 'Không thể mở hộp thời gian', status: 500 });
    }
  },

  // Xóa hộp thời gian (Kiểm tra quyền chống IDOR)
  deleteCapsule: async (req, res) => {
    try {
      const { id } = req.params;
      const isMongo = checkDbReady();

      if (id === 'capsule_welcome_demo') {
        return sendError(res, {
          message: 'Không thể xóa hộp thời gian chào mừng mặc định của hệ thống!',
          status: 403,
        });
      }

      let mongoCapsule = null;
      if (isMongo) {
        try {
          mongoCapsule = await TimeCapsule.findById(id);
        } catch (_) {}
      }

      const local = getStoreCapsules();
      const localCapsule = local.find((c) => String(c._id) === String(id));
      const targetCapsule = mongoCapsule || localCapsule;

      if (!targetCapsule) {
        return sendError(res, { message: 'Không tìm thấy hộp thời gian để xóa', status: 404 });
      }

      // 🛡️ BẢO VỆ CHỐNG IDOR: Chỉ chủ sở hữu hoặc Quản trị viên mới được phép xóa
      const isAdmin = req.user?.role === 'admin';
      const isOwner = isCapsuleOwnerOrAdmin(targetCapsule, req);

      if (!isAdmin && !isOwner) {
        return sendError(res, {
          message: 'Bạn không có quyền xóa hộp thời gian này! Chỉ chủ sở hữu hoặc quản trị viên mới được phép.',
          status: 403,
        });
      }

      if (isMongo) {
        await TimeCapsule.findByIdAndDelete(id);
      }

      const updated = local.filter((c) => String(c._id) !== String(id));
      saveStoreCapsules(updated);

      return sendSuccess(res, { data: null, message: 'Đã xóa chiếc hộp thời gian' });
    } catch (err) {
      return sendError(res, { message: 'Không thể xóa hộp thời gian', status: 500 });
    }
  },
};
