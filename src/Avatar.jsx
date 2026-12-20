import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { api, updateStoredUser } from './api';

const initialsOf = (name = '') => name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase() || 'AT';

export function Avatar({ user, size }) {
  const style = size ? { width: size, height: size, fontSize: Math.round(size / 2.6) } : undefined;
  return user?.avatar ? <img className="avatar avatar-img" style={style} src={user.avatar} alt="" /> : <div className="avatar" style={style}>{initialsOf(user?.name)}</div>;
}

// Shrinks the chosen picture to a small square so it is cheap to store.
function toSquareJpeg(file, side = 192) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const crop = Math.min(image.width, image.height);
      canvas.getContext('2d').drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop, 0, 0, side, side);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a picture.')); };
    image.src = url;
  });
}

export function AvatarUploader({ user, onChange }) {
  const input = useRef(null);
  const [message, setMessage] = useState('');
  const save = async (avatar) => {
    try {
      const data = await api('/profile/avatar', { method: 'PUT', body: JSON.stringify({ avatar }) });
      updateStoredUser(data.user);
      onChange(data.user);
      setMessage(avatar ? 'Profile picture updated.' : 'Profile picture removed.');
    } catch (error) { setMessage(error.message); }
  };
  const pick = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try { await save(await toSquareJpeg(file)); } catch (error) { setMessage(error.message); }
  };
  return <section className="panel avatar-panel"><Avatar user={user} size={84} />
    <div><h2>Profile picture</h2><p className="muted-copy">Shown next to your name across AssignTrack. PNG, JPG or WebP.</p>
      <div className="avatar-actions"><button type="button" className="primary-button" onClick={() => input.current?.click()}><Camera size={16} /> {user.avatar ? 'Change picture' : 'Upload picture'}</button>{user.avatar && <button type="button" className="secondary-button" onClick={() => save(null)}><Trash2 size={15} /> Remove</button>}</div>
      {message && <small className="avatar-message">{message}</small>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={pick} /></div>
  </section>;
}
