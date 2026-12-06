<template>
  <div class="app-head">
    <div>
      <span class="itu-kicker">Acceso</span>
      <h1 class="itu-page-title">No tienes permiso para ver esta pantalla</h1>
    </div>
    <div class="app-acts">
      <RouterLink :to="{ name: 'inicio' }" class="itu-btn">Ir a Inicio</RouterLink>
    </div>
  </div>
</template>
