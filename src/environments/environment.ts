// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import firebase from "firebase/compat/app";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "",
  authDomain: "tienda-friki-app.firebaseapp.com",
  projectId: "tienda-friki-app",
  storageBucket: "tienda-friki-app.firebasestorage.app",
  messagingSenderId: "687097500570",
  appId: ""
};

export const environment = {
  production: false,
  firebase: {
    apiKey: '',
    authDomain: 'tienda-friki-app.firebaseapp.com',
    projectId: 'tienda-friki-app',
    storageBucket: 'tienda-friki-app.firebasestorage.app',
    messagingSenderId: '687097500570',
    appId: ''
  }
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);