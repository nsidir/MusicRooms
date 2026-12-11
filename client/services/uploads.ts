import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { API_URL } from './api';
import { authHeaders } from './authHeaders';
import { serverFetch } from './serverFetch';

/** An image picked from the device, ready to upload. */
export interface PickedImage {
    blob: Blob;
    width: number;
    height: number;
}

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Natural size of an image blob (web). */
const measure = (blob: Blob): Promise<{ width: number; height: number }> => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new window.Image();
    img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
        URL.revokeObjectURL(url);
    };
    img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('That file is not an image'));
    };
    img.src = url;
});

/** Web: an image blob (a chosen file or a pasted one), measured for upload. */
export const imageFromBlob = async (blob: Blob): Promise<PickedImage> => ({ blob, ...(await measure(blob)) });

/** Web: a file input; resolves null when the dialog is dismissed. */
const pickOnWeb = (): Promise<PickedImage | null> => new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp';
    input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return resolve(null);
        try {
            resolve(await imageFromBlob(file));
        } catch (e) {
            reject(e);
        }
    };
    input.oncancel = () => resolve(null);
    input.click();
});

const pickOnDevice = async (): Promise<PickedImage | null> => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) throw new Error('Allow photo access to pick an image');
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return null;
    const blob = await (await fetch(asset.uri)).blob();
    return { blob, width: asset.width, height: asset.height };
};

/** Let the user pick an image (null = cancelled). */
export const pickImage = (): Promise<PickedImage | null> => (Platform.OS === 'web' ? pickOnWeb() : pickOnDevice());

/** Upload an image; resolves to its server path (/api/uploads/…). */
export const uploadImage = async (image: PickedImage): Promise<string> => {
    if (image.blob.size > MAX_UPLOAD_BYTES) throw new Error('Images can be up to 5 MB');
    const res = await serverFetch(`${API_URL}/api/uploads`, {
        method: 'POST',
        headers: { ...(await authHeaders()), 'Content-Type': image.blob.type || 'application/octet-stream' },
        body: image.blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data.url;
};

/** A stored image path (/api/uploads/…) or URL, as something an <Image> can load. */
export const imageSource = (url: string | null | undefined): string | null =>
    !url ? null : url.startsWith('/api/') ? `${API_URL}${url}` : url;
