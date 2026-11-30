import { createRouter, createWebHistory } from 'vue-router';
import ChargesPage from './pages/ChargesPage.vue';
import DataPage from './pages/DataPage.vue';
import OverviewPage from './pages/OverviewPage.vue';
import ReplayPage from './pages/ReplayPage.vue';
import TripsPage from './pages/TripsPage.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: OverviewPage },
    { path: '/trips', name: 'trips', component: TripsPage },
    { path: '/replay', name: 'replay', component: ReplayPage },
    { path: '/charges', name: 'charges', component: ChargesPage },
    { path: '/data', name: 'data', component: DataPage },
  ],
});
