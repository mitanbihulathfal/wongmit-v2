import { initializeApp } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyA09YhFcWKj7dO588giO2X9uYbYydVem_I",
  authDomain: "wongmit-app.firebaseapp.com",
  projectId: "wongmit-app",
  storageBucket: "wongmit-app.firebasestorage.app",
  messagingSenderId: "1005014667534",
  appId: "1:1005014667534:web:758df2acd964712b2f875f"
};

const app = initializeApp(firebaseConfig);
const secondaryApp = initializeApp(firebaseConfig, "secondary");

export const auth = getAuth(app);
export const secondaryAuth = getAuth(secondaryApp);
export const db = getFirestore(app);