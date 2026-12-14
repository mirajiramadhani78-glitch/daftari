// Firebase for the boss report page (same version family as the app, so the app's sign-in is shared)
export {initializeApp} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
export {getAuth,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
export {getFirestore,collection,getDocs,doc,getDoc} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
