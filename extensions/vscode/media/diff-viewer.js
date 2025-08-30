// Diff Viewer JavaScript
(function() {
  const vscode = acquireVsCodeApi();
  
  let currentPatches = [];
  let selectedPatch = null;

  // DOM elements
  let patchesList;
  let patchDetails;
  let refreshBtn;
  let approveBtn;
  let rejectBtn;
  let requestChangesBtn;
  let runTestsBtn;
  let feedbackModal;
  let feedbackText;
  let submitFeedbackBtn;
  let cancelFeedbackBtn;

  // Initialize when DOM is loaded
  document.addEventListener('DOMContentLoaded', function() {
    initializeElements();
    setupEventListeners();
    
    // Notify extension that webview is ready
    vscode.postMessage({ type: 'ready' });
  });

  function initializeElements() {
    patchesList = document.getElementById('patchesList');
    patchDetails = document.getElementById('patchDetails');
    refreshBtn = document.getElementById('refreshBtn');
    approveBtn = document.getElementById('approveBtn');
    rejectBtn = document.getElementById('rejectBtn');
    requestChangesBtn = document.getElementById('requestChangesBtn');
    runTestsBtn = document.getElementById('runTestsBtn');
    feedbackModal = document.getElementById('feedbackModal');
    feedbackText = document.getElementById('feedbackText');
    submitFeedbackBtn = document.getElementById('submitFeedbackBtn');
    cancelFeedbackBtn = document.getElementById('cancelFeedbackBtn');
  }

  function setupEventListeners() {
    // Refresh button
    refreshBtn?.addEventListener('click', () => {
      vscode.postMessage({ type: 'ready' });
    });

    // Patch actions
    approveBtn?.addEventListener('click', () => {
      if (selectedPatch) {
        const confirmed = confirm(`Are you sure you want to approve and apply patch "${selectedPatch.title}"?`);
        if (confirmed) {
          vscode.postMessage({ 
            type: 'approvePatch', 
            patchId: selectedPatch.id 
          });
        }
      }
    });

    rejectBtn?.addEventListener('click', () => {
      if (selectedPatch) {
        const reason = prompt('Reason for rejection (optional):');
        vscode.postMessage({ 
          type: 'rejectPatch', 
          patchId: selectedPatch.id,
          reason: reason || undefined
        });
      }
    });

    requestChangesBtn?.addEventListener('click', () => {
      if (selectedPatch) {
        showFeedbackModal();
      }
    });

    runTestsBtn?.addEventListener('click', () => {
      if (selectedPatch) {
        vscode.postMessage({ 
          type: 'runTests', 
          patchId: selectedPatch.id 
        });
      }
    });

    // Modal actions
    submitFeedbackBtn?.addEventListener('click', () => {
      const feedback = feedbackText?.value?.trim();
      if (feedback && selectedPatch) {
        vscode.postMessage({ 
          type: 'requestChanges', 
          patchId: selectedPatch.id,
          feedback: feedback
        });
        hideFeedbackModal();
      }
    });

    cancelFeedbackBtn?.addEventListener('click', () => {
      hideFeedbackModal();
    });

    // Close modal on background click
    feedbackModal?.addEventListener('click', (e) => {
      if (e.target === feedbackModal) {
        hideFeedbackModal();
      }
    });

    // Handle messages from extension
    window.addEventListener('message', event => {
      const message = event.data;
      switch (message.type) {
        case 'patchesList':
          displayPatchesList(message.patches);
          break;
        case 'showPatch':
          displayPatchDetails(message.patch);
          break;
        case 'patchApproved':
          handlePatchApproved(message.patchId, message.pullRequestUrl);
          break;
        case 'patchRejected':
          handlePatchRejected(message.patchId);
          break;
        case 'changesRequested':
          handleChangesRequested(message.patchId);
          break;
        case 'testsRunning':
          handleTestsRunning(message.patchId);
          break;
        case 'testsCompleted':
          handleTestsCompleted(message.patchId, message.results, message.success);
          break;
        case 'testsError':
          handleTestsError(message.patchId, message.error);
          break;
      }
    });
  }

  function displayPatchesList(patches) {
    currentPatches = patches;
    
    if (!patchesList) return;

    if (patches.length === 0) {
      patchesList.innerHTML = `
        <div class="empty-state">
          <h3>No pending patches</h3>
          <p>All patches have been reviewed or there are no changes to review.</p>
        </div>
      `;
      return;
    }

    const patchesHtml = patches.map(patch => {
      const totalAdded = patch.files.reduce((sum, f) => sum + f.linesAdded, 0);
      const totalRemoved = patch.files.reduce((sum, f) => sum + f.linesRemoved, 0);
      const createdDate = new Date(patch.createdAt).toLocaleDateString();
      
      return `
        <div class="patch-item" data-patch-id="${patch.id}">
          <div class="patch-item-header">
            <div class="patch-item-title">${escapeHtml(patch.title)}</div>
            <div class="patch-item-meta">
              <span>${createdDate}</span>
              <span class="status-badge ${patch.status}">${patch.status}</span>
            </div>
          </div>
          <div class="patch-item-stats">
            <div class="stat-item">
              <span class="codicon codicon-file"></span>
              ${patch.files.length} file${patch.files.length !== 1 ? 's' : ''}
            </div>
            <div class="stat-item stat-added">
              <span class="codicon codicon-add"></span>
              +${totalAdded}
            </div>
            <div class="stat-item stat-removed">
              <span class="codicon codicon-remove"></span>
              -${totalRemoved}
            </div>
          </div>
        </div>
      `;
    }).join('');

    patchesList.innerHTML = patchesHtml;

    // Add click handlers for patch items
    patchesList.querySelectorAll('.patch-item').forEach(item => {
      item.addEventListener('click', () => {
        const patchId = item.dataset.patchId;
        const patch = patches.find(p => p.id === patchId);
        if (patch) {
          selectPatch(patch);
        }
      });
    });
  }

  function selectPatch(patch) {
    selectedPatch = patch;
    
    // Update selection in list
    patchesList?.querySelectorAll('.patch-item').forEach(item => {
      item.classList.remove('selected');
      if (item.dataset.patchId === patch.id) {
        item.classList.add('selected');
      }
    });

    displayPatchDetails(patch);
  }

  function displayPatchDetails(patch) {
    if (!patchDetails) return;

    selectedPatch = patch;
    patchDetails.style.display = 'block';

    // Update patch header
    const patchTitle = document.getElementById('patchTitle');
    const patchDate = document.getElementById('patchDate');
    const patchStatus = document.getElementById('patchStatus');
    const patchDescription = document.getElementById('patchDescription');
    const patchSummary = document.getElementById('patchSummary');

    if (patchTitle) patchTitle.textContent = patch.title;
    if (patchDate) patchDate.textContent = new Date(patch.createdAt).toLocaleString();
    if (patchStatus) {
      patchStatus.textContent = patch.status;
      patchStatus.className = `status-badge ${patch.status}`;
    }
    if (patchDescription) patchDescription.textContent = patch.description;
    if (patchSummary) patchSummary.textContent = patch.summary;

    // Update risks section
    const patchRisks = document.getElementById('patchRisks');
    const risksList = document.getElementById('risksList');
    if (patch.risks && patch.risks.length > 0) {
      patchRisks.style.display = 'block';
      risksList.innerHTML = patch.risks.map(risk => `<li>${escapeHtml(risk)}</li>`).join('');
    } else {
      patchRisks.style.display = 'none';
    }

    // Update files list
    displayFilesList(patch.files);

    // Update test results
    displayTestResults(patch.testResults);

    // Update action buttons state
    updateActionButtons(patch);
  }

  function displayFilesList(files) {
    const filesList = document.getElementById('filesList');
    if (!filesList) return;

    const filesHtml = files.map(file => {
      const changeTypeClass = file.changeType.toLowerCase();
      const fileExtension = file.path.split('.').pop() || '';
      
      return `
        <div class="file-item">
          <div class="file-info">
            <span class="codicon codicon-file file-icon"></span>
            <span class="file-path">${escapeHtml(file.path)}</span>
            <span class="file-change-type ${changeTypeClass}">${file.changeType}</span>
          </div>
          <div class="file-stats">
            <span class="stat-added">+${file.linesAdded}</span>
            <span class="stat-removed">-${file.linesRemoved}</span>
          </div>
          <div class="file-actions">
            <button class="btn btn-small btn-secondary" onclick="openFile('${file.path}')">
              <span class="codicon codicon-go-to-file"></span>
              Open
            </button>
            <button class="btn btn-small btn-secondary" onclick="showDiff('${file.path}')">
              <span class="codicon codicon-diff"></span>
              Diff
            </button>
          </div>
        </div>
      `;
    }).join('');

    filesList.innerHTML = filesHtml;
  }

  function displayTestResults(testResults) {
    const patchTests = document.getElementById('patchTests');
    const testResultsContainer = document.getElementById('testResults');
    
    if (!testResults || testResults.length === 0) {
      patchTests.style.display = 'none';
      return;
    }

    patchTests.style.display = 'block';

    const testsHtml = testResults.map(test => {
      const statusClass = test.status.toLowerCase();
      const duration = test.duration ? `${test.duration}ms` : '';
      
      return `
        <div class="test-item">
          <div class="test-info">
            <div class="test-status ${statusClass}"></div>
            <span class="test-name">${escapeHtml(test.name)}</span>
            ${duration ? `<span class="test-duration">${duration}</span>` : ''}
          </div>
          ${test.error ? `<div class="test-error">${escapeHtml(test.error)}</div>` : ''}
        </div>
      `;
    }).join('');

    testResultsContainer.innerHTML = testsHtml;
  }

  function updateActionButtons(patch) {
    const isPending = patch.status === 'pending';
    
    if (approveBtn) {
      approveBtn.disabled = !isPending;
    }
    if (rejectBtn) {
      rejectBtn.disabled = !isPending;
    }
    if (requestChangesBtn) {
      requestChangesBtn.disabled = !isPending;
    }
  }

  function showFeedbackModal() {
    if (feedbackModal) {
      feedbackModal.style.display = 'flex';
      if (feedbackText) {
        feedbackText.value = '';
        feedbackText.focus();
      }
    }
  }

  function hideFeedbackModal() {
    if (feedbackModal) {
      feedbackModal.style.display = 'none';
    }
  }

  function handlePatchApproved(patchId, pullRequestUrl) {
    if (selectedPatch && selectedPatch.id === patchId) {
      selectedPatch.status = 'approved';
      updateActionButtons(selectedPatch);
      
      // Update status in the list
      const patchItem = patchesList?.querySelector(`[data-patch-id="${patchId}"]`);
      if (patchItem) {
        const statusBadge = patchItem.querySelector('.status-badge');
        if (statusBadge) {
          statusBadge.textContent = 'approved';
          statusBadge.className = 'status-badge approved';
        }
      }
    }

    // Show success message
    showNotification('Patch approved successfully!', 'success');
    
    if (pullRequestUrl) {
      showNotification(`Pull request created: ${pullRequestUrl}`, 'info');
    }
  }

  function handlePatchRejected(patchId) {
    if (selectedPatch && selectedPatch.id === patchId) {
      selectedPatch.status = 'rejected';
      updateActionButtons(selectedPatch);
      
      // Update status in the list
      const patchItem = patchesList?.querySelector(`[data-patch-id="${patchId}"]`);
      if (patchItem) {
        const statusBadge = patchItem.querySelector('.status-badge');
        if (statusBadge) {
          statusBadge.textContent = 'rejected';
          statusBadge.className = 'status-badge rejected';
        }
      }
    }

    showNotification('Patch rejected', 'warning');
  }

  function handleChangesRequested(patchId) {
    showNotification('Change request sent', 'info');
  }

  function handleTestsRunning(patchId) {
    if (runTestsBtn) {
      runTestsBtn.disabled = true;
      runTestsBtn.innerHTML = '<span class="codicon codicon-loading codicon-modifier-spin"></span> Running Tests...';
    }
  }

  function handleTestsCompleted(patchId, results, success) {
    if (runTestsBtn) {
      runTestsBtn.disabled = false;
      runTestsBtn.innerHTML = '<span class="codicon codicon-play"></span> Run Tests';
    }

    if (selectedPatch && selectedPatch.id === patchId) {
      selectedPatch.testResults = results;
      displayTestResults(results);
    }

    const message = success ? 'Tests completed successfully' : 'Some tests failed';
    const type = success ? 'success' : 'warning';
    showNotification(message, type);
  }

  function handleTestsError(patchId, error) {
    if (runTestsBtn) {
      runTestsBtn.disabled = false;
      runTestsBtn.innerHTML = '<span class="codicon codicon-play"></span> Run Tests';
    }

    showNotification(`Test execution failed: ${error}`, 'error');
  }

  function showNotification(message, type = 'info') {
    // Create notification element
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.textContent = message;
    
    // Style the notification
    Object.assign(notification.style, {
      position: 'fixed',
      top: '20px',
      right: '20px',
      padding: '12px 16px',
      borderRadius: '4px',
      color: 'var(--vscode-notificationToast-foreground)',
      backgroundColor: 'var(--vscode-notificationToast-background)',
      border: '1px solid var(--vscode-notificationToast-border)',
      zIndex: '1001',
      maxWidth: '300px',
      fontSize: '13px',
      boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)'
    });

    document.body.appendChild(notification);

    // Remove after 3 seconds
    setTimeout(() => {
      if (notification.parentNode) {
        notification.parentNode.removeChild(notification);
      }
    }, 3000);
  }

  // Global functions for file actions
  window.openFile = function(filePath, lineNumber) {
    vscode.postMessage({ 
      type: 'openFile', 
      filePath: filePath,
      lineNumber: lineNumber
    });
  };

  window.showDiff = function(filePath) {
    if (selectedPatch) {
      const file = selectedPatch.files.find(f => f.path === filePath);
      if (file) {
        // For now, we'll use VS Code's built-in diff viewer
        // In a real implementation, you'd need to get the old and new content
        vscode.postMessage({ 
          type: 'showDiff', 
          filePath: filePath,
          oldContent: '', // Would need to be provided by the patch
          newContent: ''  // Would need to be provided by the patch
        });
      }
    }
  };

  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
})();