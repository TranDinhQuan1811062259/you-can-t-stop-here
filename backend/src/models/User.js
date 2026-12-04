import mongoose from 'mongoose';
import { hashPassword, comparePassword } from '../utils/hash.js';

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Vui lòng nhập họ tên hoặc biệt danh'],
      trim: true,
    },
    email: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      lowercase: true,
    },
    phone: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    password: {
      type: String,
      required: false,
      select: false,
      minlength: [6, 'Mật khẩu phải có ít nhất 6 ký tự'],
    },
    hasPassword: {
      type: Boolean,
      default: true,
    },
    role: {
      type: String,
      enum: ['user', 'moderator', 'admin'],
      default: 'user',
    },
    status: {
      type: String,
      enum: ['active', 'banned'],
      default: 'active',
      index: true,
    },
    // Trạng thái kích hoạt và bảo mật OTP (chỉ lưu hash OTP)
    isVerified: {
      type: Boolean,
      default: false,
    },
    otpHash: {
      type: String,
      default: null,
      select: false,
    },
    otpCode: {
      type: String,
      default: null,
      select: false,
    },
    otpExpires: {
      type: Date,
      default: null,
      select: false,
    },
    otpAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    otpLastSentAt: {
      type: Date,
      default: null,
      select: false,
    },
    otpPurpose: {
      type: String,
      enum: ['register', 'login', 'login_2fa', 'reset_password', null],
      default: null,
      select: false,
    },
    otpTargetEmail: {
      type: String,
      default: null,
      lowercase: true,
      trim: true,
      select: false,
    },
    pinHash: {
      type: String,
      default: null,
      select: false,
    },
    pinFailedAttempts: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    pinLockedUntil: {
      type: Date,
      default: null,
      select: false,
    },
    twoFactorEnabled: {
      type: Boolean,
      default: false,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    securityQuestions: {
      type: [
        {
          question: {
            type: String,
            required: true,
            trim: true,
            maxlength: 200,
          },
          answerHash: {
            type: String,
            required: true,
            select: false,
          },
        },
      ],
      default: [],
      validate: {
        validator: (arr) => !Array.isArray(arr) || arr.length <= 2,
        message: 'Mỗi tài khoản chỉ được thiết lập tối đa 2 câu hỏi bảo mật.',
      },
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    authProvider: {
      type: String,
      enum: ['local', 'google', 'facebook', 'x', 'linkedin', 'github'],
      default: 'local',
    },
    googleId: {
      type: String,
      sparse: true,
      select: false,
    },
    providerId: {
      type: String,
      default: '',
      select: false,
    },
    jobTitle: {
      type: String,
      default: 'Thành viên cộng đồng',
      trim: true,
    },
    avatar: {
      type: String,
      default: '',
    },
    coverImage: {
      type: String,
      default: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?auto=format&fit=crop&w=1200&q=80',
    },
    bio: {
      type: String,
      default: 'Chỉ là một người đang cố gắng mỗi ngày trong công việc.',
    },
    friends: [
      {
        type: mongoose.Schema.Types.Mixed,
        ref: 'User',
      },
    ],
    allowStrangerNotifications: {
      type: Boolean,
      default: true,
    },
    chatStatus: {
      type: String,
      enum: ['online', 'busy', 'offline'],
      default: 'online',
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
    socialLinks: {
      facebook: { type: String, default: '', trim: true },
      instagram: { type: String, default: '', trim: true },
      tiktok: { type: String, default: '', trim: true },
      x: { type: String, default: '', trim: true },
      linkedin: { type: String, default: '', trim: true },
      github: { type: String, default: '', trim: true },
      website: { type: String, default: '', trim: true },
    },
    customLayout: {
      theme: { type: String, default: 'default' },
      bgGradient: { type: String, default: '' },
      bgColor: { type: String, default: '' },
      frameStyle: { type: String, default: 'none' },
      ambientEffect: { type: String, default: 'particles' },
    },
    profileMusic: {
      enabled: { type: Boolean, default: true },
      title: { type: String, default: 'Lofi Chill - Đêm muộn ở văn phòng' },
      artist: { type: String, default: "You Can't Stop Here Chill Room" },
      sourceType: {
        type: String,
        enum: ['preset', 'youtube', 'soundcloud', 'tiktok', 'custom'],
        default: 'preset',
      },
      url: {
        type: String,
        default: 'https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3?filename=lofi-study-112191.mp3',
      },
      presetId: { type: String, default: 'lofi_night' },
    },
    sosCalmingMusicUrl: {
      type: String,
      default: '',
      trim: true,
    },
    customVoiceProfile: {
      enabled: { type: Boolean, default: false },
      voiceName: { type: String, default: 'Giọng đọc chính chủ của tôi' },
      sampleAudioUrl: { type: String, default: '' },
      pitch: { type: Number, default: 1.0 },
      rate: { type: Number, default: 1.0 },
      timbre: { type: String, default: 'authentic' },
      recordedAt: { type: Date },
    },
    // =========================================================================
    // PERSONAL MOTIVATION VAULT & LIVE MUSIC INTERACTIONS (HUBS & STREAKS)
    // =========================================================================
    likedTracks: {
      type: [String],
      default: [],
    },
    savedQuotes: [
      {
        id: { type: String, default: () => new mongoose.Types.ObjectId().toString() },
        text: { type: String, required: true },
        author: { type: String, default: '' },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    streakCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastCheckInDate: {
      type: Date,
      default: null,
    },
    personalNotes: [
      {
        content: {
          type: String,
          required: [true, 'Nội dung mục tiêu không được để trống'],
          trim: true,
          maxlength: [300, 'Nội dung mục tiêu tối đa 300 ký tự'],
        },
        completed: {
          type: Boolean,
          default: false,
        },
        createdAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  {
    timestamps: true,
  }
);

// Chuẩn hóa email/phone rỗng thành undefined để sparse unique index không xung đột
userSchema.pre('validate', function (next) {
  if (typeof this.email === 'string') {
    const cleanEmail = this.email.trim().toLowerCase();
    this.email = cleanEmail || undefined;
  } else if (this.email === null) {
    this.email = undefined;
  }

  if (typeof this.phone === 'string') {
    const cleanPhone = this.phone.trim();
    this.phone = cleanPhone || undefined;
  } else if (this.phone === null) {
    this.phone = undefined;
  }

  if (!this.email && !this.phone) {
    this.invalidate('email', 'Tài khoản bắt buộc phải có ít nhất Email hoặc Số điện thoại');
  }
  next();
});

// Hash password trước khi lưu (chống double-hash nếu password đã ở dạng hash)
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  if (
    typeof this.password === 'string' &&
    (this.password.startsWith('$2a$') ||
      this.password.startsWith('$2b$') ||
      this.password.startsWith('$2y$') ||
      this.password.startsWith('scrypt:'))
  ) {
    return next();
  }
  this.password = await hashPassword(this.password);
  next();
});

// So sánh mật khẩu
userSchema.methods.comparePassword = async function (candidatePassword) {
  return comparePassword(candidatePassword, this.password);
};

export default mongoose.model('User', userSchema);
