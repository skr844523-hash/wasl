// Media uploads go to the owner's own Cloudinary cloud (free plan, no card).
// Uploads are unsigned through an upload preset he creates in his Cloudinary console;
// the cloud name and preset are not secrets, and the preset only allows uploading.
export const CLOUD_NAME = 'drf5sgzbb'
export const UPLOAD_PRESET = 'wasl_unsigned'
