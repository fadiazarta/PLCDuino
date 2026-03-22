#!/usr/bin/env python3
"""
Backend Health Check Test for PLCDuino
Tests basic backend functionality to ensure it's running correctly.
"""

import requests
import sys
import os
from datetime import datetime

def load_backend_url():
    """Load backend URL from frontend env file"""
    frontend_env_path = '/app/frontend/.env'
    try:
        with open(frontend_env_path, 'r') as f:
            for line in f:
                if line.startswith('REACT_APP_BACKEND_URL='):
                    return line.split('=', 1)[1].strip()
    except FileNotFoundError:
        print("❌ Frontend .env file not found")
        return None
    return None

def test_health_endpoint():
    """Test the basic health endpoint GET /api/"""
    backend_url = load_backend_url()
    if not backend_url:
        print("❌ Could not load backend URL from frontend .env")
        return False
    
    endpoint = f"{backend_url}/api/"
    print(f"🔍 Testing health endpoint: {endpoint}")
    
    try:
        response = requests.get(endpoint, timeout=10)
        
        print(f"📊 Status Code: {response.status_code}")
        print(f"📋 Response: {response.json()}")
        
        if response.status_code == 200:
            data = response.json()
            if data.get("message") == "Hello World":
                print("✅ Health endpoint working correctly")
                return True
            else:
                print(f"❌ Unexpected response data: {data}")
                return False
        else:
            print(f"❌ Unexpected status code: {response.status_code}")
            return False
            
    except requests.exceptions.RequestException as e:
        print(f"❌ Connection error: {e}")
        return False
    except Exception as e:
        print(f"❌ Unexpected error: {e}")
        return False

def test_status_endpoints():
    """Test the status check endpoints (POST and GET /api/status)"""
    backend_url = load_backend_url()
    if not backend_url:
        return False
    
    # Test POST /api/status
    post_endpoint = f"{backend_url}/api/status"
    print(f"🔍 Testing POST status endpoint: {post_endpoint}")
    
    try:
        test_data = {"client_name": "test_client_health_check"}
        response = requests.post(post_endpoint, json=test_data, timeout=10)
        
        print(f"📊 POST Status Code: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            print(f"📋 POST Response: {data}")
            print("✅ POST status endpoint working correctly")
        else:
            print(f"❌ POST status endpoint failed with status: {response.status_code}")
            return False
            
    except requests.exceptions.RequestException as e:
        print(f"❌ POST status endpoint connection error: {e}")
        return False
    except Exception as e:
        print(f"❌ POST status endpoint unexpected error: {e}")
        return False
    
    # Test GET /api/status
    get_endpoint = f"{backend_url}/api/status"
    print(f"🔍 Testing GET status endpoint: {get_endpoint}")
    
    try:
        response = requests.get(get_endpoint, timeout=10)
        
        print(f"📊 GET Status Code: {response.status_code}")
        
        if response.status_code == 200:
            data = response.json()
            print(f"📋 GET Response: Found {len(data)} status check records")
            print("✅ GET status endpoint working correctly")
            return True
        else:
            print(f"❌ GET status endpoint failed with status: {response.status_code}")
            return False
            
    except requests.exceptions.RequestException as e:
        print(f"❌ GET status endpoint connection error: {e}")
        return False
    except Exception as e:
        print(f"❌ GET status endpoint unexpected error: {e}")
        return False

def main():
    """Run all backend health checks"""
    print("=" * 60)
    print("🚀 PLCDuino Backend Health Check")
    print("=" * 60)
    print(f"⏰ Test Time: {datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    print()
    
    # Load and display configuration
    backend_url = load_backend_url()
    print(f"🌐 Backend URL: {backend_url}")
    print()
    
    success_count = 0
    total_tests = 2
    
    # Test 1: Health endpoint
    print("📍 Test 1: Health Endpoint (/api/)")
    if test_health_endpoint():
        success_count += 1
    print()
    
    # Test 2: Status endpoints
    print("📍 Test 2: Status Endpoints (/api/status)")
    if test_status_endpoints():
        success_count += 1
    print()
    
    # Summary
    print("=" * 60)
    print(f"📊 Test Summary: {success_count}/{total_tests} tests passed")
    
    if success_count == total_tests:
        print("✅ All backend health checks passed!")
        return 0
    else:
        print("❌ Some backend tests failed!")
        return 1

if __name__ == "__main__":
    sys.exit(main())