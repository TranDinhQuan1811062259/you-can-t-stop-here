import mongoose from 'mongoose';

const postSchema = new mongoose.Schema(
  {
    postType: {
      type: String,
      enum: ['article', 'photo', 'video'],
      default: 'article',
      index: true,
    },
    type: {
      type: String,
      enum: ['article', 'photo', 'video'],
      default: 'article',
    },
    imageUrl: {
      type: String,
      default: '',
      trim: true,
    },
    videoUrl: {
      type: String,
      default: '',
      trim: true,
    },
    caption: {
      type: String,
      default: '',
      trim: true,
    },
    subtitleVtt: {
      type: String,
      default: '',
    },
    readingTime: {
      type: Number,
      default: 1,
      min: 1,
    },
    mediaUrls: [
      {
        type: String,
        trim: true,
      },
    ],
    title: {
      type: String,
      required: [true, 'Tiêu đề tâm sự/bài viết là bắt buộc'],
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    summary: {
      type: String,
      required: [true, 'Tóm tắt bài viết là bắt buộc'],
      trim: true,
    },
    content: {
      type: String,
      required: [true, 'Nội dung tâm sự là bắt buộc'],
    },
    coverImage: {
      type: String,
      default: '/images/sun.jpg',
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Danh mục bài viết là bắt buộc'],
    },
    tags: [
      {
        type: String,
        trim: true,
      },
    ],
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    author: {
      type: String,
      default: 'Ẩn danh',
    },
    authorJob: {
      type: String,
      default: 'Người đi làm',
    },
    authorAvatar: {
      type: String,
      default: '',
    },
    authorSocialLinks: {
      facebook: { type: String, default: '', trim: true },
      instagram: { type: String, default: '', trim: true },
      tiktok: { type: String, default: '', trim: true },
      x: { type: String, default: '', trim: true },
      linkedin: { type: String, default: '', trim: true },
      website: { type: String, default: '', trim: true },
    },
    views: {
      type: Number,
      default: 0,
    },
    cheersCount: {
      type: Number,
      default: 0,
    },
    reactions: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
        },
        userName: {
          type: String,
          default: 'Người dùng',
        },
        userAvatar: {
          type: String,
          default: '',
        },
        types: [
          {
            type: String,
            enum: ['sympathy', 'stop', 'love', 'encourage', 'hug', 'tea', 'coffee', 'goodnight'],
          },
        ],
      },
    ],
    reactionCounts: {
      sympathy: { type: Number, default: 0 },
      stop: { type: Number, default: 0 },
      love: { type: Number, default: 0 },
      encourage: { type: Number, default: 0 },
      hug: { type: Number, default: 0 },
      tea: { type: Number, default: 0 },
      coffee: { type: Number, default: 0 },
      goodnight: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    showReactionCount: {
      type: Boolean,
      default: true,
    },
    allowComments: {
      type: Boolean,
      default: true,
    },
    sharesCount: {
      type: Number,
      default: 0,
    },
    repostCount: {
      type: Number,
      default: 0,
    },
    repostedBy: [
      {
        user: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
        },
        userName: {
          type: String,
          default: '',
        },
        userAvatar: {
          type: String,
          default: '',
        },
        repostedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    visibility: {
      type: String,
      enum: ['public', 'friends'],
      default: 'public',
    },
    isPublished: {
      type: Boolean,
      default: true,
    },
    audioMood: {
      type: String,
      enum: ['auto', 'melancholic', 'uplifting', 'child', 'podcast', 'custom_voice'],
      default: 'auto',
    },
    voiceGender: {
      type: String,
      enum: ['female', 'male'],
      default: 'female',
    },
    voiceRegion: {
      type: String,
      enum: ['north', 'central', 'south'],
      default: 'north',
    },
    customVoiceProfile: {
      voiceName: { type: String, default: '' },
      sampleAudioUrl: { type: String, default: '' },
      pitch: { type: Number, default: 1.0 },
      rate: { type: Number, default: 1.0 },
      timbre: { type: String, default: 'authentic' },
    },
    personalMusic: {
      enabled: { type: Boolean, default: false },
      url: { type: String, default: '' },
      provider: { type: String, default: '' },
      title: { type: String, default: '' },
      artist: { type: String, default: '' },
    },
    isFlagged: {
      type: Boolean,
      default: false,
    },
    flagReason: {
      type: String,
      default: '',
    },
    moderationStatus: {
      type: String,
      enum: ['approved', 'flagged', 'removed'],
      default: 'approved',
    },
    atmosphere: {
      theme: {
        type: String,
        enum: ['default', 'horror', 'joy', 'sadness', 'drama', 'healing'],
        default: 'default',
      },
      soundEnabled: {
        type: Boolean,
        default: true,
      },
      soundEffect: {
        type: String,
        default: 'auto',
      },
      bgPreset: {
        type: String,
        default: 'default',
      },
      customColor: {
        type: String,
        default: '',
      },
      customBgGradient: {
        type: String,
        default: '',
      },
      particleEffect: {
        type: String,
        enum: ['none', 'fog', 'rain', 'sparkles', 'heartbeat_pulse', 'fireflies'],
        default: 'none',
      },
    },
  },
  {
    timestamps: true,
  }
);

// Tạo text index để hỗ trợ tìm kiếm toàn văn
postSchema.index({ title: 'text', summary: 'text', content: 'text' });

export default mongoose.model('Post', postSchema);
