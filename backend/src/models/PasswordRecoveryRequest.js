import mongoose from 'mongoose';

const adminQuestionItemSchema = new mongoose.Schema(
  {
    question: {
      type: String,
      required: true,
      trim: true,
      maxlength: [300, 'Câu hỏi tối đa 300 ký tự'],
    },
    answer: {
      type: String,
      default: '',
      trim: true,
      maxlength: [500, 'Câu trả lời tối đa 500 ký tự'],
    },
  },
  { _id: false }
);

const passwordRecoveryRequestSchema = new mongoose.Schema(
  {
    identifier: {
      type: String,
      required: [true, 'Thiếu thông tin định danh tài khoản'],
      trim: true,
      maxlength: 160,
    },
    email: {
      type: String,
      default: '',
      lowercase: true,
      trim: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    note: {
      type: String,
      default: '',
      trim: true,
      maxlength: [1000, 'Ghi chú tối đa 1000 ký tự'],
    },
    securityCheckStatus: {
      type: String,
      enum: ['matched', 'mismatched', 'not_set'],
      required: true,
      default: 'not_set',
    },
    status: {
      type: String,
      enum: ['auto_resolved', 'pending', 'question_sent', 'answered', 'resolved', 'rejected'],
      default: 'pending',
      index: true,
    },
    adminQuestions: {
      type: [adminQuestionItemSchema],
      default: [],
      validate: {
        validator: (arr) => !Array.isArray(arr) || arr.length <= 3,
        message: 'Tối đa 3 câu hỏi mở xác minh từ Quản trị viên.',
      },
    },
    verifyTokenHash: {
      type: String,
      default: undefined,
      index: true,
      sparse: true,
    },
    verifyTokenExpires: {
      type: Date,
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    resolvedByEmail: {
      type: String,
      default: '',
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

passwordRecoveryRequestSchema.index({ createdAt: -1 });

export default mongoose.model('PasswordRecoveryRequest', passwordRecoveryRequestSchema);
