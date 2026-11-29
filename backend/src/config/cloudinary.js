/**
 * Kiểm tra xem các biến môi trường Cloudinary đã được cấu hình hợp lệ hay chưa
 */
export const isCloudinaryConfigured = () => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  return Boolean(
    cloudName &&
      apiKey &&
      apiSecret &&
      cloudName !== 'your_cloud_name' &&
      apiKey !== 'your_api_key' &&
      apiSecret !== 'your_api_secret'
  );
};

/**
 * Cấu hình Cloudinary và tải buffer ảnh/video trực tiếp qua Stream (resource_type: 'auto')
 */
export const uploadToCloudinary = async (fileBuffer, folder = 'you_cant_stop_here') => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();

  if (!isCloudinaryConfigured()) {
    throw new Error(
      'Chưa cấu hình tài khoản Cloudinary! Vui lòng thiết lập CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY và CLOUDINARY_API_SECRET.'
    );
  }

  if (!fileBuffer || fileBuffer.length === 0) {
    throw new Error('Buffer tệp rỗng, không thể tải lên Cloudinary.');
  }

  try {
    const cloudinaryModule = await import('cloudinary');
    const cloudinary = cloudinaryModule.v2;

    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });

    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'auto',
          timeout: 120000,
        },
        (error, result) => {
          if (error) return reject(error);
          if (!result?.secure_url || !String(result.secure_url).startsWith('https://')) {
            return reject(new Error('Cloudinary không trả về đường dẫn HTTPS secure_url hợp lệ.'));
          }
          resolve({
            url: result.secure_url,
            secure_url: result.secure_url,
            public_id: result.public_id,
            resource_type: result.resource_type,
            format: result.format,
            width: result.width,
            height: result.height,
            duration: result.duration,
          });
        }
      );

      uploadStream.end(fileBuffer);
    });
  } catch (err) {
    if (err.code === 'ERR_MODULE_NOT_FOUND') {
      throw new Error(
        'Chưa cài đặt thư viện cloudinary! Vui lòng chạy lệnh: npm install trong thư mục backend'
      );
    }
    throw err;
  }
};

