// Instagram-style ConnectHub — Enhanced (Dark mode fix, toasts, storage upload, edit profile, delete posts)

// --- Firebase imports ---
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, serverTimestamp,
  collection, addDoc, query, orderBy, onSnapshot, limit,
  deleteDoc, getDocs, where, startAfter, updateDoc
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";
import {
  getStorage, ref, uploadBytes, getDownloadURL
} from "https://www.gstatic.com/firebasejs/11.0.1/firebase-storage.js";


// --- Firebase config ---
const firebaseConfig = {
  apiKey: "AIzaSyC2oJGAAS0yJLyN2bIquoyNJIuF2eJVU9w",
  authDomain: "socialnetwork-3572e.firebaseapp.com",
  projectId: "socialnetwork-3572e",
  storageBucket: "socialnetwork-3572e.firebasestorage.app",
  messagingSenderId: "972185002081",
  appId: "1:972185002081:web:0b91a001d3c7d3a2654a20",
};

// --- init ---
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);

// --- DOM ---
const toastStack = document.getElementById("toastStack");

const authModal = document.getElementById("authModal");
const appRoot = document.getElementById("app");
const googleBtn = document.getElementById("googleBtn");
const authHint = document.getElementById("authHint");

const darkModeToggle = document.getElementById("darkModeToggle");
const navAvatar = document.getElementById("navAvatar");
const userAvatar = document.getElementById("userAvatar");

const postInput = document.getElementById("postInput");
const imageUrlInput = document.getElementById("imageUrlInput");
const fileBtn = document.getElementById("fileBtn");
const fileInput = document.getElementById("fileInput");
const fileName = document.getElementById("fileName");
const postBtn = document.getElementById("postBtn");
const newsFeed = document.getElementById("newsFeed");

// bottom nav + modals
const homeBtn = document.getElementById("homeBtn");
const searchBtn = document.getElementById("searchBtn");
const postBtnNav = document.getElementById("postBtnNav");
const reelsBtn = document.getElementById("reelsBtn");
const profileBtn = document.getElementById("profileBtn");

const searchModal = document.getElementById("searchModal");
const searchInput = document.getElementById("searchInput");
const searchClose = document.getElementById("searchClose");
const searchResults = document.getElementById("searchResults");

const profileModalEl = document.getElementById("profileModal");
const profileName = document.getElementById("profileName");
const profileBio = document.getElementById("profileBio");
const profileGrid = document.getElementById("profileGrid");
const profileClose = document.getElementById("profileClose");
const editProfileOpen = document.getElementById("editProfileOpen");

// Profile edit modal
const profileEditModal = document.getElementById("profileEditModal");
const editDisplayName = document.getElementById("editDisplayName");
const editBio = document.getElementById("editBio");
const editAvatar = document.getElementById("editAvatar");
const profileEditCancel = document.getElementById("profileEditCancel");
const profileEditSave = document.getElementById("profileEditSave");

// Pagination / infinite scroll
let lastVisible = null;
let loadingMore = false;
const PAGE_SIZE = 10; // posts per page

// cached posts (for client search + quick re-render)
let cachedPosts = [];

// --- utils ---
const show = el => el.classList.remove("hidden");
const hide = el => el.classList.add("hidden");
const escapeHtml = (s) => String(s || "")
  .replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;");

function toast(msg, type="info") {
  const id = `t${Date.now()}${Math.random().toString(16).slice(2)}`;
  const box = document.createElement("div");
  const color =
    type === "error" ? "bg-red-600 text-white" :
    type === "success" ? "bg-emerald-600 text-white" :
    "bg-black text-white dark:bg-white dark:text-black";
  box.id = id;
  box.className = `rounded-lg px-3 py-2 shadow text-sm animate-slide-up ${color}`;
  box.textContent = msg;
  toastStack.appendChild(box);
  setTimeout(() => box.remove(), 2600);
}

// --- auth ---
googleBtn?.addEventListener("click", async () => {
  try {
    googleBtn.disabled = true;
    googleBtn.classList.add("opacity-70","cursor-not-allowed");
    authHint.textContent = "Opening Google sign-in…";
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch(e){
    toast(e.code || "Login failed", "error");
    authHint.textContent = e.message || "";
  } finally {
    googleBtn.disabled = false;
    googleBtn.classList.remove("opacity-70","cursor-not-allowed");
  }
});

// theme
darkModeToggle?.addEventListener("click", () => {
  const html = document.documentElement;
  html.classList.toggle("dark");
  const isDark = html.classList.contains("dark");
  localStorage.setItem("theme", isDark ? "dark" : "light");
});

// --- state ---
let feedUnsub = null;

// --- auth state ---
onAuthStateChanged(auth, async (user) => {
  if (user) {
    hide(authModal); show(appRoot);
    await ensureUserDoc(user);
    await applyProfile(user.uid);
    loadInitialFeed().catch(err => {
      toast("Failed to load feed", "error");
      console.error(err);
    });
  } else {
    show(authModal); hide(appRoot);
    if (feedUnsub) { feedUnsub(); feedUnsub = null; }
  }
});

async function ensureUserDoc(user) {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  const displayName = user.displayName || "Anonymous";
  const handle = (displayName || "")
    .toLowerCase()
    .replace(/\s+/g, "")               // remove spaces
    .replace(/[^a-z0-9_]/g, "");        // allow only a-z0-9_

  if (!snap.exists()) {
    await setDoc(userRef, {
      displayName,
      handle,
      avatar: user.photoURL || "",
      bio: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } else {
    const data = snap.data() || {};
    const patch = {};
    if (!data.handle) patch.handle = handle;
    if (Object.keys(patch).length) {
      patch.updatedAt = serverTimestamp();
      await setDoc(userRef, patch, { merge: true });
    }
  }
}

async function applyProfile(uid) {
  const snap = await getDoc(doc(db, "users", uid));
  const data = snap.data() || {};
  const avatar = data.avatar || "https://via.placeholder.com/100?text=U";
  userAvatar.src = avatar;
  navAvatar.src = avatar;
}

// helper to extract tags/mentions
function extractTags(text) {
  const tags = new Set();
  const mentions = new Set();
  if (!text) return { tags: [], mentions: [] };

  const tagRe = /#([A-Za-z0-9_]+)/g;
  let m;
  while ((m = tagRe.exec(text)) !== null) tags.add(m[1].toLowerCase());

  const mentionRe = /@([A-Za-z0-9_]+)/g;
  while ((m = mentionRe.exec(text)) !== null) mentions.add(m[1].toLowerCase());

  return { tags: Array.from(tags), mentions: Array.from(mentions) };
}

// --- Upload image (optional) ---
let fileToUpload = null;
fileBtn?.addEventListener("click", () => fileInput?.click());
fileInput?.addEventListener("change", () => {
  const f = fileInput.files?.[0];
  fileToUpload = f || null;
  fileName.textContent = f ? `Selected: ${f.name}` : "";
});

async function maybeUploadFile(file, uid) {
  if (!file) return "";
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g,"_").toLowerCase();
  const path = `posts/${uid}/${Date.now()}_${safeName}`;
  const r = ref(storage, path);
  await uploadBytes(r, file);
  const url = await getDownloadURL(r);
  return url;
}

postBtn?.addEventListener("click", async () => {
  const user = auth.currentUser;
  if (!user) { toast("Please login first", "error"); return; }

  const caption = postInput.value.trim();
  const imageURLRaw = imageUrlInput?.value?.trim?.() || "";

  if (!caption && !imageURLRaw && !fileToUpload) {
    toast("Write a caption or add an image", "error");
    postInput.classList.add("animate-shake");
    setTimeout(() => postInput.classList.remove("animate-shake"), 400);
    return;
  }

  try {
    postBtn.disabled = true;
    postBtn.classList.add("opacity-70","cursor-not-allowed");

    const uSnap = await getDoc(doc(db, "users", user.uid));
    const u = uSnap.data() || {};
    const uploadedUrl = await maybeUploadFile(fileToUpload, user.uid);
    const finalImageURL = uploadedUrl || imageURLRaw || "";

    const { tags: hashtags, mentions } = extractTags(caption);

    await addDoc(collection(db, "posts"), {
      uid: user.uid,
      author: u.displayName || user.displayName || "User",
      handle: u.handle || (u.displayName||"").toLowerCase().replace(/\s+/g,""),
      avatar: u.avatar || user.photoURL || "",
      content: caption.slice(0, 1000),
      imageURL: finalImageURL,
      hashtags,
      mentions,
      createdAt: serverTimestamp()
    });

    // reset
    postInput.value = "";
    if (imageUrlInput) imageUrlInput.value = "";
    if (fileInput) fileInput.value = "";
    fileToUpload = null;
    fileName.textContent = "";
    toast("Posted!", "success");

    // refresh top portion by reloading initial page (optional: prepend, but keep it simple)
    // await loadInitialFeed();
  } catch (e) {
    console.error(e);
    toast("Failed to post", "error");
  } finally {
    postBtn.disabled = false;
    postBtn.classList.remove("opacity-70","cursor-not-allowed");
  }
});


function renderFeed(posts) {
  newsFeed.innerHTML = "";
  if (!posts.length) {
    const empty = document.createElement("div");
    empty.className = "px-4 py-12 text-center text-black/60 dark:text-white/60";
    empty.textContent = "No posts yet. Be the first to post!";
    newsFeed.appendChild(empty);
    return;
  }
  posts.forEach(p => newsFeed.appendChild(renderPostCard(p)));
}

// --- Infinite Scrolling Feed ---

// First page loader
async function loadInitialFeed() {
  newsFeed.innerHTML = ""; // clear skeletons
  cachedPosts = [];
  lastVisible = null;

  const q = query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(PAGE_SIZE));
  const snap = await getDocs(q);

  snap.forEach(docSnap => {
    const p = { id: docSnap.id, ...docSnap.data() };
    newsFeed.appendChild(renderPostCard(p));
    cachedPosts.push(p);
  });

  lastVisible = snap.docs[snap.docs.length - 1] || null;
  if (!snap.size) renderFeed([]);
}

// Load next page
async function loadMorePosts() {
  if (loadingMore || !lastVisible) return;
  loadingMore = true;

  const q = query(
    collection(db, "posts"),
    orderBy("createdAt", "desc"),
    startAfter(lastVisible),
    limit(PAGE_SIZE)
  );
  const snap = await getDocs(q);

  snap.forEach(docSnap => {
    const p = { id: docSnap.id, ...docSnap.data() };
    newsFeed.appendChild(renderPostCard(p));
    cachedPosts.push(p);
  });

  lastVisible = snap.docs[snap.docs.length - 1] || null;
  loadingMore = false;
}

// Auto-load more when near bottom
window.addEventListener("scroll", () => {
  if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 200) {
    loadMorePosts().catch(console.error);
  }
});


function renderSearchResults(results) {
  searchResults.innerHTML = "";
  results.slice(0, 100).forEach(p => {
    const row = document.createElement("div");
    row.className = "p-2 rounded hover:bg-black/5 dark:hover:bg-white/5 flex gap-3 items-center cursor-pointer";
    row.innerHTML = `
      <img src="${escapeHtml(p.avatar || 'https://via.placeholder.com/40?text=U')}" class="w-8 h-8 rounded-full object-cover">
      <div class="flex-1">
        <div class="font-semibold text-sm">${escapeHtml(p.author || 'User')}</div>
        <div class="text-xs text-black/60 dark:text-white/60">${escapeHtml((p.content || '').slice(0, 80))}</div>
      </div>
    `;
    row.addEventListener("click", () => {
      // close search and show this single post in feed
      searchModal.classList.add("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
      renderFeed([p]);
    });
    searchResults.appendChild(row);
  });
}

// like toggle
async function toggleLike(postId) {
  const user = auth.currentUser; if (!user) { toast("Please login first"); return; }
  const likeRef = doc(db, "posts", postId, "likes", user.uid);
  const s = await getDoc(likeRef);
  if (s.exists()) await deleteDoc(likeRef);
  else await setDoc(likeRef, { createdAt: serverTimestamp() });
}

// delete post (owner only)
async function tryDeletePost(postId, ownerUid) {
  const user = auth.currentUser;
  if (!user || user.uid !== ownerUid) return;
  const ok = confirm("Delete this post?");
  if (!ok) return;
  try {
    await deleteDoc(doc(db, "posts", postId));
    toast("Post deleted", "success");
    // remove from DOM + cache
    const idx = cachedPosts.findIndex(p => p.id === postId);
    if (idx >= 0) cachedPosts.splice(idx, 1);
    const card = document.getElementById(`post-${postId}`);
    if (card) card.remove();
  } catch(e) {
    console.error(e);
    toast("Failed to delete post", "error");
  }
}

// render post
function renderPostCard(p) {
  const el = document.createElement("article");
  el.id = `post-${p.id}`;
  el.className = "bg-white dark:bg-black border-y border-black/10 dark:border-white/10";

  const time = p.createdAt?.toDate?.()
    ? p.createdAt.toDate().toLocaleString()
    : "Just now";

  const isOwner = auth.currentUser && p.uid === auth.currentUser.uid;

  el.innerHTML = `
    <div class="px-4">
      <div class="flex items-center gap-3 py-2">
        <img src="${escapeHtml(p.avatar || 'https://via.placeholder.com/40?text=U')}" class="w-8 h-8 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/20" alt="">
        <div class="flex flex-col flex-1">
          <span class="text-sm font-semibold">${escapeHtml(p.author || 'User')}</span>
          <span class="text-xs text-black/50 dark:text-white/50">${time}</span>
        </div>
        ${isOwner ? `<button class="tap text-xl px-2 moreBtn" title="Delete">⋮</button>` : ""}
      </div>
    </div>

    ${p.imageURL
      ? `<div><img src="${escapeHtml(p.imageURL)}" class="w-full max-h-[80vh] object-contain bg-black" alt=""></div>`
      : `<div class="px-4 pt-2"><p class="text-base">${escapeHtml(p.content || '')}</p></div>`}

    <div class="px-3 pt-2">
      <div class="flex items-center gap-4 text-2xl">
        <button class="tap likeBtn">♡</button>
        <button class="tap commentBtn">💬</button>
        <span class="flex-1"></span>
        <button class="tap">🔖</button>
      </div>
      <div class="mt-1 text-sm">
        <span class="likesCount font-semibold">0</span> likes
      </div>
      ${p.imageURL && p.content
        ? `<div class="mt-1"><span class="font-semibold">${escapeHtml(p.author || 'User')}</span> <span>${escapeHtml(p.content)}</span></div>`
        : `${!p.imageURL && p.content ? '' : ''}`
      }
      <button class="tap mt-1 text-black/50 dark:text-white/50 text-sm viewComments">View comments</button>
      <div class="comments hidden mt-2 space-y-2"></div>
      <div class="addComment hidden mt-2 flex gap-2 items-center">
        <input type="text" class="commentInput flex-1 bg-transparent border border-black/20 dark:border-white/20 rounded px-3 py-1 text-sm placeholder-black/40 dark:placeholder-white/40" placeholder="Add a comment...">
        <button class="sendComment text-sm px-3 py-1 rounded bg-black text-white dark:bg-white dark:text-black font-semibold">Post</button>
      </div>
    </div>
  `;

  // likes
  const likeBtn = el.querySelector(".likeBtn");
  const likesCountEl = el.querySelector(".likesCount");
  const user = auth.currentUser;
  const likesUnsub = onSnapshot(collection(db, "posts", p.id, "likes"), (s) => {
    likesCountEl.textContent = String(s.size);
    if (user && s.docs.find(d => d.id === user.uid)) {
      likeBtn.textContent = "❤️";
      likeBtn.classList.add("animate-pop");
      setTimeout(() => likeBtn.classList.remove("animate-pop"), 160);
    } else likeBtn.textContent = "♡";
  });
  likeBtn.addEventListener("click", () => toggleLike(p.id));

  // comments
  const viewBtn = el.querySelector(".viewComments");
  const commentsDiv = el.querySelector(".comments");
  const addCommentRow = el.querySelector(".addComment");
  const commentInput = el.querySelector(".commentInput");
  const sendBtn = el.querySelector(".sendComment");
  let opened = false;
  viewBtn.addEventListener("click", () => {
    if (opened) return; opened = true;
    commentsDiv.classList.remove("hidden");
    addCommentRow.classList.remove("hidden");
    const q = query(collection(db, "posts", p.id, "comments"), orderBy("createdAt","asc"), limit(50));
    onSnapshot(q, (snap) => {
      commentsDiv.innerHTML = "";
      snap.forEach(cs => {
        const c = cs.data();
        const row = document.createElement("div");
        row.className = "text-sm";
        row.innerHTML = `<span class="font-semibold">${escapeHtml(c.author || 'User')}</span> <span>${escapeHtml(c.text || '')}</span>`;
        commentsDiv.appendChild(row);
      });
    });
  });
  sendBtn.addEventListener("click", async () => {
    const text = commentInput.value.trim(); if (!text) return;
    const u = auth.currentUser; if (!u) { toast("Please login first"); return; }
    const uSnap = await getDoc(doc(db, "users", u.uid));
    const ud = uSnap.data() || {};
    await addDoc(collection(db, "posts", p.id, "comments"), {
      uid: u.uid,
      author: ud.displayName || u.displayName || "User",
      avatar: ud.avatar || u.photoURL || "",
      text: text.slice(0,500),
      createdAt: serverTimestamp()
    });
    commentInput.value = "";
  });

  // delete menu
  const moreBtn = el.querySelector(".moreBtn");
  if (moreBtn) {
    moreBtn.addEventListener("click", () => tryDeletePost(p.id, p.uid));
  }

  return el;
}


// --- sign out (right-click avatar) ---
navAvatar?.addEventListener("contextmenu", async (e) => {
  e.preventDefault();
  if (confirm("Logout?")) await signOut(auth);
});


async function openProfile() {
  const user = auth.currentUser;
  if (!user) {
    toast("Please login first", "error");
    return;
  }

  // Load user info
  const uSnap = await getDoc(doc(db, "users", user.uid));
  const ud = uSnap.data() || {};
  profileName.textContent = ud.displayName || user.displayName || "You";
  profileBio.textContent = ud.bio || "";

  // Show profile modal
  profileGrid.innerHTML = `<div class="col-span-3 py-8 text-center text-black/60 dark:text-white/60">Loading...</div>`;
  profileModalEl.classList.remove("hidden");

  // Fetch posts by this user
  const q = query(
    collection(db, "posts"),
    where("uid", "==", user.uid),
    orderBy("createdAt", "desc"),
    limit(200)
  );
  const snap = await getDocs(q);

  // Render posts as grid
  profileGrid.innerHTML = "";
  snap.forEach(docSnap => {
    const p = { id: docSnap.id, ...docSnap.data() };
    const tile = document.createElement("div");
    tile.className = "relative pb-[100%] overflow-hidden rounded";

    if (p.imageURL) {
      tile.innerHTML = `<img src="${escapeHtml(p.imageURL)}" class="absolute inset-0 w-full h-full object-cover" alt="">`;
    } else {
      tile.innerHTML = `<div class="absolute inset-0 flex items-center justify-center bg-black/5 dark:bg-white/5 p-2 text-xs text-center">${escapeHtml((p.content||'').slice(0,120))}</div>`;
    }

    // click = close profile modal + show that post
    tile.addEventListener("click", () => {
      profileModalEl.classList.add("hidden");
      window.scrollTo({ top: 0, behavior: "smooth" });
      renderFeed([p]);
    });

    profileGrid.appendChild(tile);
  });

  if (!snap.size) {
    profileGrid.innerHTML = `<div class="col-span-3 py-8 text-center text-black/60 dark:text-white/60">No posts yet</div>`;
  }
}

// --- Bottom Nav Button Handlers ---

// 🏠 Home: scroll to top + show full feed
homeBtn?.addEventListener("click", () => {
  window.scrollTo({ top: 0, behavior: "smooth" });
  renderFeed(cachedPosts); // re-render full feed
});

// 🔍 Search: open search modal
searchBtn?.addEventListener("click", () => {
  searchInput.value = "";
  searchResults.innerHTML = "";
  searchModal.classList.remove("hidden"); // show search modal
  searchInput.focus();
});

// Close search modal
searchClose?.addEventListener("click", () => {
  searchModal.classList.add("hidden");
});

// Search as you type (filters cached posts)
searchInput?.addEventListener("input", (e) => {
  const term = (e.target.value || "").trim().toLowerCase();
  if (!term) {
    searchResults.innerHTML = "";
    return;
  }
  const results = cachedPosts.filter(p =>
    (p.author || "").toLowerCase().includes(term) ||
    (p.content || "").toLowerCase().includes(term)
  );
  renderSearchResults(results);
});

// ➕ Post: scroll to composer
postBtnNav?.addEventListener("click", () => {
  document.getElementById("postInput")?.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

// 🎬 Reels (placeholder)
reelsBtn?.addEventListener("click", () => {
  toast("🎬 Reels feature coming soon!");
});

// 👤 Profile: open profile modal
profileBtn?.addEventListener("click", openProfile);

// Close profile modal
profileClose?.addEventListener("click", () => {
  profileModalEl.classList.add("hidden");
});

// Edit profile open/close
editProfileOpen?.addEventListener("click", async () => {
  const u = auth.currentUser; if (!u) { toast("Please login first"); return; }
  const snap = await getDoc(doc(db, "users", u.uid));
  const d = snap.data() || {};
  editDisplayName.value = d.displayName || u.displayName || "";
  editBio.value = d.bio || "";
  editAvatar.value = d.avatar || u.photoURL || "";
  profileEditModal.classList.remove("hidden");
});
profileEditCancel?.addEventListener("click", () => profileEditModal.classList.add("hidden"));
profileEditSave?.addEventListener("click", async () => {
  const u = auth.currentUser; if (!u) { toast("Please login first"); return; }
  try {
    await setDoc(doc(db, "users", u.uid), {
      displayName: editDisplayName.value.trim().slice(0,50),
      bio: editBio.value.trim().slice(0,160),
      avatar: editAvatar.value.trim(),
      updatedAt: serverTimestamp()
    }, { merge: true });
    await applyProfile(u.uid);
    toast("Profile updated", "success");
    profileEditModal.classList.add("hidden");
  } catch (e) {
    console.error(e);
    toast("Failed to update profile", "error");
  }
});